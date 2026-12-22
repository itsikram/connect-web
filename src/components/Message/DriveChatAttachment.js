import React, { useEffect, useState } from "react";
import { driveChatFile, driveDownloadName, fetchDriveChatFile } from "../../utils/privateChatFiles";

export function useDriveChatMedia(reference) {
  const [media, setMedia] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setMedia(null);
    setFailed(false);
    if (!driveChatFile(reference)) return undefined;

    const controller = new AbortController();
    let url;
    fetchDriveChatFile(reference, controller.signal)
      .then(({ data, headers }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setMedia({ reference, url, name: driveDownloadName(headers["content-disposition"]) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });

    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [reference]);

  return { media: media?.reference === reference ? media : null, failed };
}

export default function DriveChatAttachment({ reference }) {
  const [requested, setRequested] = useState(false);
  const image = driveChatFile(reference)?.[2] === "image";
  const { media, failed } = useDriveChatMedia(image || requested ? reference : null);

  if (image) {
    // Only the picture, like any chat photo: no file name under it.
    if (failed) {
      return (
        <div className="message-attachment-frame is-failed">
          <i className="fa fa-image" aria-hidden="true"></i>
          <span>Photo unavailable</span>
        </div>
      );
    }
    return media ? (
      <a
        href={media.url}
        target="_blank"
        rel="noreferrer"
        className="message-attachment-frame is-loaded"
        aria-label="Open photo"
      >
        <img className="message-attachment" src={media.url} alt="Photo" decoding="async" />
      </a>
    ) : (
      <div className="message-attachment-frame is-loading" aria-label="Loading photo">
        <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
      </div>
    );
  }

  return (
    <div className="message-container cg-file">
      <span className="cg-file-icon" aria-hidden="true">
        <i className="fa fa-file"></i>
      </span>
      {media ? (
        <a className="cg-file-name" href={media.url} download={media.name}>{media.name}</a>
      ) : failed ? (
        <span className="cg-file-name">Attachment unavailable</span>
      ) : requested ? (
        <span className="cg-file-name">Loading…</span>
      ) : (
        <button type="button" className="cg-file-name" onClick={() => setRequested(true)}>Open attachment</button>
      )}
    </div>
  );
}
