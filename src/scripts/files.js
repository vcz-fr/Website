// File downloads and pickers shared by the apps

/** Saves content (a Blob, or text of the given type) as a download */
export function download(content, fileName, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  a.download = fileName;
  a.click();
  // Revoking at once can cancel the download in some browsers
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** Opens the file picker and calls onFile with the chosen file, if any */
export function pickFile(accept, onFile) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.onchange = () => input.files[0] && onFile(input.files[0]);
  input.click();
}
