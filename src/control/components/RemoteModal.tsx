import { useEffect, useState } from "react";
import { REMOTE_OFF, RemoteStatus } from "../../shared/remote";

interface Props {
  onClose: () => void;
}

export default function RemoteModal({ onClose }: Props) {
  const [status, setStatus] = useState<RemoteStatus>(REMOTE_OFF);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.obh?.getRemoteStatus().then(setStatus);
    return window.obh?.onRemotePhones((phones) => setStatus((s) => ({ ...s, phones })));
  }, []);

  async function run(action: () => Promise<RemoteStatus>) {
    setBusy(true);
    try {
      setStatus(await action());
    } finally {
      setBusy(false);
    }
  }

  const { running, url, otherUrls, code, qrDataUrl, phones, error } = status;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Phone remote</h3>
        <p className="modal-hint">
          Control the slides from a phone on the same WiFi as this computer. There is nothing to
          install on the phone.
        </p>

        {error && <p className="modal-error">{error}</p>}

        {running && url && (
          <>
            <div className="remote-pairing">
              {qrDataUrl && <img src={qrDataUrl} alt="QR code that opens the phone remote" />}
              <div>
                <p>Scan this with the phone's camera.</p>
                <p className="modal-hint">Or type this address in the phone's browser:</p>
                <p className="remote-url">{url.replace("http://", "")}</p>
                <p className="modal-hint">Then enter this code:</p>
                <p className="remote-code">{code}</p>
              </div>
            </div>
            <p className="remote-phones" role="status">
              {phones === 0
                ? "No phone connected yet"
                : `${phones} ${phones === 1 ? "phone" : "phones"} connected`}
            </p>
            <p className="modal-hint">
              Page won't open? If Windows asks about network access for Only Believe, choose
              Allow.
              {otherUrls.length > 0 &&
                ` You can also try ${otherUrls.map((u) => u.replace("http://", "")).join(" or ")}.`}
            </p>
            <p className="modal-hint">
              Anyone with this code can change the slides. A new code disconnects every phone.
            </p>
          </>
        )}

        <div className="modal-actions">
          {running && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => run(() => window.obh.newRemoteCode())}
            >
              New code
            </button>
          )}
          <div className="modal-actions-right">
            <button className="btn" onClick={onClose}>
              Close
            </button>
            <button
              className={running ? "btn" : "btn btn-primary"}
              disabled={busy}
              onClick={() =>
                run(() => (running ? window.obh.stopRemote() : window.obh.startRemote()))
              }
            >
              {running ? "Turn off" : "Turn on"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
