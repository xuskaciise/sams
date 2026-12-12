// Browser-only helpers for picking images into a coding assignment's
// "assets/" folder (lecturer form + example-code editor). No React, no
// prisma — just FileReader.
import { MAX_IMAGE_BYTES, MAX_TASK_ASSETS, isImageFile, safeUploadName, type CodingFile } from "@/lib/coding";

// Reads the picked files as data: URLs; anything over MAX_IMAGE_BYTES or not
// an image type is reported instead of read.
export async function readImageFiles(list: FileList | File[]): Promise<{ images: CodingFile[]; rejected: string[] }> {
  const picked = Array.from(list);
  const rejected: string[] = [];
  const ok = picked.filter((f) => {
    const good = f.size <= MAX_IMAGE_BYTES && isImageFile(safeUploadName(f.name));
    if (!good) rejected.push(f.name);
    return good;
  });
  const images = await Promise.all(
    ok.map(
      (file) =>
        new Promise<CodingFile | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve({ name: safeUploadName(file.name), content: String(reader.result) });
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        })
    )
  );
  return { images: images.filter((i): i is CodingFile => !!i), rejected };
}

// Adds images under "assets/", renaming duplicates (logo-2.png …), capped at
// MAX_TASK_ASSETS. Returns the new list, the added names and whether the cap cut some off.
export function addToAssets(current: CodingFile[], images: CodingFile[]): { assets: CodingFile[]; added: string[]; capped: boolean } {
  const names = new Set(current.map((f) => f.name.toLowerCase()));
  const next = [...current];
  const added: string[] = [];
  for (const img of images) {
    let name = `assets/${img.name}`;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `assets/${img.name.replace(/(\.[^.]+)$/, `-${i}$1`)}`;
    names.add(name.toLowerCase());
    next.push({ name, content: img.content });
    added.push(name);
  }
  return {
    assets: next.slice(0, MAX_TASK_ASSETS),
    added: added.filter((n) => next.slice(0, MAX_TASK_ASSETS).some((f) => f.name === n)),
    capped: next.length > MAX_TASK_ASSETS,
  };
}
