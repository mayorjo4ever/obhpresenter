import * as ort from "onnxruntime-web";
import {
  buildCommandGraph,
  GraphNode,
  Slots,
  toCommand,
  VoiceCommand,
  VoiceVocabulary,
} from "./commandGraph";
import { computeFeatures, FEATURE_BANDS, SAMPLE_RATE } from "./fbank";

export interface VoiceGuess {
  command: VoiceCommand;
  /** Natural log of the likelihood; only differences mean anything */
  score: number;
}

export interface VoiceResult {
  /** Different commands, likeliest first */
  guesses: VoiceGuess[];
  /** What it sounded like when any English was allowed */
  freeText: string;
  freeScore: number;
}

export interface ModelFiles {
  encoder: string;
  decoder: string;
  joiner: string;
  /** Contents of tokens.txt */
  tokens: string;
}

const BLANK = 0;
const DIM = 512;
/** How many different beginnings are followed at the same time */
const BEAM = 32;
const MAX_GUESSES = 5;

/** A place in the graph, with what was understood on the way there */
interface Position {
  node: GraphNode;
  slots: Slots;
}

interface Hypothesis {
  tokens: number[];
  score: number;
  /** All the readings of the same sounds: "twenty six" is also 20:6 */
  positions: Position[];
  /** Pieces that may follow, and where they lead */
  next: Map<number, Position[]>;
}

function logSumExp(a: number, b: number): number {
  const max = Math.max(a, b);
  return max + Math.log1p(Math.exp(-Math.abs(a - b)));
}

/** Turns one row of joiner output into log probabilities, in place. */
function logSoftmax(row: Float32Array): void {
  let max = -Infinity;
  for (const v of row) if (v > max) max = v;
  let sum = 0;
  for (const v of row) sum += Math.exp(v - max);
  const norm = max + Math.log(sum);
  for (let i = 0; i < row.length; i++) row[i] -= norm;
}

/** Follows the links that need no sound. */
function withLinks(positions: Position[]): Position[] {
  const all = [...positions];
  for (let i = 0; i < all.length; i++) {
    for (const { to, slots } of all[i].node.links) {
      all.push({ node: to, slots: slots ? { ...all[i].slots, ...slots } : all[i].slots });
    }
  }
  return all;
}

export class VoiceRecognizer {
  private readonly pieces: string[] = [];
  private readonly ids = new Map<string, number>();
  private readonly contexts = new Map<number, Float32Array>();
  private vocabulary = "";
  private root: GraphNode | null = null;

  private constructor(
    private readonly encoder: ort.InferenceSession,
    private readonly decoder: ort.InferenceSession,
    private readonly joiner: ort.InferenceSession,
    tokens: string
  ) {
    for (const line of tokens.trim().split(/\r?\n/)) {
      const [piece, id] = line.split(/\s+/);
      this.pieces[Number(id)] = piece;
      this.ids.set(piece, Number(id));
    }
  }

  static async load(files: ModelFiles): Promise<VoiceRecognizer> {
    return new VoiceRecognizer(
      await ort.InferenceSession.create(files.encoder),
      await ort.InferenceSession.create(files.decoder),
      await ort.InferenceSession.create(files.joiner),
      files.tokens
    );
  }

  setVocabulary(vocabulary: VoiceVocabulary): void {
    const key = JSON.stringify(vocabulary);
    if (key === this.vocabulary) return;
    this.vocabulary = key;
    this.root = buildCommandGraph(vocabulary);
  }

  async recognize(samples: Float32Array): Promise<VoiceResult> {
    if (!this.root) throw new Error("The vocabulary has not been set");
    const { sound, frames } = await this.encode(samples);

    let beam = [this.hypothesis([], 0, [{ node: this.root, slots: {} }])];
    let free = { tokens: [] as number[], score: 0 };

    for (let t = 0; t < frames; t++) {
      const rows = await this.join(sound.subarray(t * DIM, (t + 1) * DIM), [
        free.tokens,
        ...beam.map((h) => h.tokens),
      ]);

      const best = rows[0].reduce((top, v, i) => (v > rows[0][top] ? i : top), 0);
      free = {
        tokens: best === BLANK ? free.tokens : [...free.tokens, best],
        score: free.score + rows[0][best],
      };

      const candidates = new Map<
        string,
        { from: Hypothesis; token: number | null; score: number }
      >();
      beam.forEach((from, i) => {
        const row = rows[i + 1];
        const add = (key: string, token: number | null, score: number) => {
          const same = candidates.get(key);
          if (same) same.score = logSumExp(same.score, score);
          else candidates.set(key, { from, token, score });
        };
        const key = from.tokens.join(" ");
        add(key, null, from.score + row[BLANK]);
        for (const token of from.next.keys()) {
          add(key ? `${key} ${token}` : String(token), token, from.score + row[token]);
        }
      });
      beam = Array.from(candidates.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, BEAM)
        .map(({ from, token, score }) =>
          token === null
            ? { ...from, score }
            : this.hypothesis([...from.tokens, token], score, from.next.get(token)!)
        );
    }

    return {
      guesses: this.rank(beam),
      freeText: free.tokens
        .map((id) => this.pieces[id])
        .join("")
        .replaceAll("▁", " ")
        .trim()
        .toLowerCase(),
      freeScore: free.score,
    };
  }

  private rank(beam: Hypothesis[]): VoiceGuess[] {
    const guesses = new Map<string, VoiceGuess>();
    for (const { positions, score } of beam) {
      for (const { node, slots } of positions) {
        if (!node.isEnd) continue;
        const command = toCommand(slots);
        const key = JSON.stringify(command);
        const same = guesses.get(key);
        if (same) same.score = logSumExp(same.score, score);
        else guesses.set(key, { command, score });
      }
    }
    // On a tie, the simpler reading: Psalm 23 rather than Psalm 20:3.
    const detail = ({ command }: VoiceGuess) =>
      command.type === "bible" && command.verse !== null ? 1 : 0;
    return Array.from(guesses.values())
      .sort((a, b) =>
        Math.abs(a.score - b.score) < 0.01 ? detail(a) - detail(b) : b.score - a.score
      )
      .slice(0, MAX_GUESSES);
  }

  private hypothesis(tokens: number[], score: number, entered: Position[]): Hypothesis {
    const positions = withLinks(entered);
    const next = new Map<number, Position[]>();
    for (const { node, slots } of positions) {
      for (const [piece, to] of node.arcs) {
        const id = this.ids.get(piece)!;
        const targets = next.get(id);
        if (targets) targets.push({ node: to, slots });
        else next.set(id, [{ node: to, slots }]);
      }
    }
    return { tokens, score, positions, next };
  }

  private async encode(samples: Float32Array) {
    // A little silence at the end lets the model finish the last word.
    const padded = new Float32Array(samples.length + SAMPLE_RATE * 0.5);
    padded.set(samples);
    const features = computeFeatures(padded);
    const count = features.length / FEATURE_BANDS;
    const output = await this.encoder.run({
      x: new ort.Tensor("float32", features, [1, count, FEATURE_BANDS]),
      x_lens: new ort.Tensor("int64", BigInt64Array.of(BigInt(count)), [1]),
    });
    return {
      sound: output.encoder_out.data as Float32Array,
      frames: Number((output.encoder_out_lens.data as BigInt64Array)[0]),
    };
  }

  /** Log probabilities of every piece coming next, for each hypothesis. */
  private async join(frame: Float32Array, histories: number[][]): Promise<Float32Array[]> {
    const count = histories.length;
    const frames = new Float32Array(count * DIM);
    const contexts = new Float32Array(count * DIM);
    for (let i = 0; i < count; i++) {
      frames.set(frame, i * DIM);
      contexts.set(await this.context(histories[i]), i * DIM);
    }
    const { logit } = await this.joiner.run({
      encoder_out: new ort.Tensor("float32", frames, [count, DIM]),
      decoder_out: new ort.Tensor("float32", contexts, [count, DIM]),
    });
    const data = logit.data as Float32Array;
    const size = data.length / count;
    return histories.map((_, i) => {
      const row = data.subarray(i * size, (i + 1) * size);
      logSoftmax(row);
      return row;
    });
  }

  /** The model's view of what was said so far. It only looks at the last two
   * pieces, so the answers are worth keeping. */
  private async context(tokens: number[]): Promise<Float32Array> {
    const [a, b] = [BLANK, BLANK, ...tokens].slice(-2);
    const key = a * 65536 + b;
    let context = this.contexts.get(key);
    if (!context) {
      const { decoder_out } = await this.decoder.run({
        y: new ort.Tensor("int64", BigInt64Array.of(BigInt(a), BigInt(b)), [1, 2]),
      });
      context = decoder_out.data as Float32Array;
      this.contexts.set(key, context);
    }
    return context;
  }
}
