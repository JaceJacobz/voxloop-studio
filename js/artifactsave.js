/*
 * Voxloop — saving a file from inside a Claude preview (v2.27.2)
 *
 * A page shown as a Claude artifact cannot start a download itself (an <a download> link does nothing there). The preview offers a
 * "downloads" permission instead: the page hands over the file, the person confirms, and the app saves it. That permission only
 * takes certain file types, and a WAV is not one of them, so a WAV is put in a zip (the zip holds the same WAV, unchanged).
 *
 * Every download in the app goes through an <a download> click (downloadBlob in export.js and the other exports). This file stands in
 * for that click ONLY when the page is running inside the preview (window.claude exists and grants "downloads"); everywhere else the
 * click is the browser's own and nothing here runs.
 */
(function () {
  "use strict";
  const native = HTMLAnchorElement.prototype.click;
  const TAKEN = /\.(gif|png|jpe?g|webp|mp4|webm|mov|txt|json|md|docx|pptx|epub|csv|ttf|html|svg|pdf|xlsx|zip|fig)$/i;   // what the preview's save accepts
  const say = text => { try { if (window.VLUI && typeof window.VLUI.toast === "function") window.VLUI.toast(text); else console.log("[save] " + text); } catch (err) { console.log("[save] " + text); } };
  const inPreview = () => Boolean(window.claude && typeof window.claude.use === "function");

  async function saveThroughPreview(link) {
    const downloads = await window.claude.use("downloads");
    if (!downloads) return false;                                   // this view has no save: the browser's own click will do
    let name = link.download || "voxloop-file";
    const blob = await (await fetch(link.href)).blob();
    let data = blob;
    if (!TAKEN.test(name)) {
      if (typeof makeZip !== "function") throw new Error("cannot pack " + name);
      data = await makeZip([{ name, data: new Uint8Array(await blob.arrayBuffer()) }]);
      name = name.replace(/\.[^.\/\\]*$/, "") + ".zip";
    }
    try {
      await downloads.save({ filename: name, data });
      say("Saved " + name);
    } catch (err) {
      const code = err && err.code;
      if (code === "declined") return true;                         // the person said no: nothing to report
      if (code === "host_unavailable" || code === "unavailable" || code === "not_granted") say("This view cannot save files. Use Smooth listen to hear the beat here, or download from your own web address.");
      else if (code === "too_large") say("That file is too big to save from here. Download it from your own web address instead.");
      else say("Could not save " + name + (err && err.message ? ": " + err.message : ""));
    }
    return true;
  }

  HTMLAnchorElement.prototype.click = function () {
    const link = this, args = arguments;
    if (!inPreview() || !link.hasAttribute("download") || !/^blob:/.test(link.href)) return native.apply(link, args);
    saveThroughPreview(link).then(handled => { if (!handled) native.apply(link, args); }, err => { console.warn(err); say("Could not save the file: " + (err && err.message ? err.message : err)); });
  };
  window.VLArtifactSave = { inPreview, TAKEN };
})();
