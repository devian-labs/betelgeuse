"use client";

import { useEffect, useState } from "react";
import { detectDevice, pickDownload, type Device } from "@/lib/download";
import { MICROSOFT_STORE_URL, PLAY_STORE_URL } from "@/lib/site";
import { useRelease } from "./GitHub";

/**
 * Downloads the build for this device straight away (on Android and Windows, opens its store listing).
 * It also moves to the download section, which explains the warning unsigned builds bring up and lists
 * the other builds. Without a build to offer (an iPhone, or no release), it just goes there.
 */
export function NavDownload({ home = true }: { home?: boolean }) {
  const { release } = useRelease();
  const [device, setDevice] = useState<Device | null>(null);
  useEffect(() => void detectDevice().then(setDevice), []);
  // Off the home page, Download leads to its download section (which explains the first-launch warning) rather
  // than starting a file with no explanation.
  const asset = home && release && device ? pickDownload(release.assets, device) : null;
  // Android phones and Windows PCs get the store listing rather than a file: it installs without a
  // warning and keeps itself up to date.
  const store = device?.os === "Android" ? PLAY_STORE_URL : device?.os === "Windows" ? MICROSOFT_STORE_URL : null;
  if (store) {
    return (
      <a className="button small primary nav-download" href={store}>
        Download
      </a>
    );
  }
  return (
    <a
      className="button small primary nav-download"
      href={asset?.url ?? (home ? "#download" : "/#download")}
      onClick={() => {
        // Not by changing the URL: that would cancel the download while GitHub redirects it.
        if (asset) document.getElementById("download")?.scrollIntoView({ behavior: "smooth" });
      }}
    >
      Download
    </a>
  );
}
