// Vercel refuses any request over 4.5 MB (error 413), so photos are made smaller
// in the browser before they are sent. The server stores them at 1600px anyway.
(function () {
  const LIMIT = 4 * 1024 * 1024; // all the photos of one request, together
  const STEPS = [[2000, 0.88], [1600, 0.85], [1600, 0.72], [1200, 0.7], [1000, 0.6]];

  async function smaller(file, side, quality) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (err) {
      throw new Error(`"${file.name}" can't be read as a photo. Use a JPG, PNG or WebP file.`);
    }
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // WebP keeps transparent backgrounds; a browser that can't write it gives a PNG instead
    let blob = await new Promise((done) => canvas.toBlob(done, "image/webp", quality));
    if (blob && blob.type !== "image/webp" && file.type === "image/jpeg") {
      blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
    }
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type.split("/")[1].replace("jpeg", "jpg");
    return new File([blob], file.name.replace(/\.[^.]*$/, "") + "." + ext, { type: blob.type });
  }

  const total = (files) => files.reduce((sum, f) => sum + f.size, 0);

  // Same photos, same order, small enough to send.
  async function fitPhotos(files) {
    if (total(files) <= LIMIT) return files;
    for (const [side, quality] of STEPS) {
      const out = [];
      for (const file of files) {
        // photos already under their share stay as they are
        out.push(file.size <= LIMIT / files.length ? file : await smaller(file, side, quality));
      }
      if (total(out) <= LIMIT) return out;
    }
    throw new Error("These photos are too big to send together. Choose fewer photos.");
  }

  // Sends the form and always gives back { success, error }, also when the answer isn't JSON.
  window.sendWithPhotos = async function (url, data, field, button) {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      const files = data.getAll(field).filter((f) => typeof f !== "string" && f.size);
      if (files.length) {
        const ready = await fitPhotos(files);
        data.delete(field);
        ready.forEach((f) => data.append(field, f, f.name));
      }
      const res = await fetch(url, { method: "POST", body: data });
      if (res.status === 413) return { success: false, error: "The photos are too big. Choose fewer photos." };
      try {
        return await res.json();
      } catch (err) {
        return { success: false, error: `Not saved (server error ${res.status}). Try again.` };
      }
    } catch (err) {
      console.error(err);
      const offline = err instanceof TypeError;
      return { success: false, error: offline ? "Not saved: check your connection and try again." : err.message };
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  };
})();
