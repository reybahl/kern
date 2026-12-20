import { required } from "./lib/assert";
import { invoke } from "@tauri-apps/api/core";
import { native } from "./workspace";

const cacheName = "kern-images";
const imageSuffix = /\.(png|jpe?g|gif|webp|svg)$/i;
export function supportedImage(file: File) {
  return file.size > 0 && imageSuffix.test(file.name);
}

export async function importImage(root: string, document: string, file: File) {
  const bytes = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const id = Array.from(new Uint8Array(hash, 0, 6), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const alt =
    file.name
      .replace(imageSuffix, "")
      .replace(/[\r\n]+/g, " ")
      .trim() || "Image";
  const stem =
    alt
      .replace(/[^a-z0-9]+/gi, "-")
      .slice(0, 60)
      .replace(/^-|-$/g, "") || "image";
  const name =
    stem +
    "-" +
    id +
    "." +
    required(
      file.name.split(".").at(-1),
      'file.name.split(".").at(-1)',
    ).toLowerCase();
  const path = "assets/" + name;
  if (native) {
    await invoke("store_image", bytes, {
      headers: {
        "x-root": encodeURIComponent(root),
        "x-document": encodeURIComponent(document),
        "x-image": name,
      },
    });
  } else {
    const cache = await caches.open(cacheName);
    await cache.put(path, new Response(bytes));
  }
  return "![" + alt.replace(/[\\[\]]/g, "\\$&") + "](" + path + ")";
}

async function readImage(root: string, name: string, local: string) {
  if (native) return invoke<ArrayBuffer>("image", { root, name });
  const stored = await (await caches.open(cacheName)).match(local);
  if (!stored) throw Error("Image unavailable");
  return stored.arrayBuffer();
}

// Resolve relative paths against the current file. Rust also enforces the folder boundary.
export function loadImages(block: HTMLElement, root: string, file: string) {
  let alive = true;
  const urls: string[] = [];
  for (const img of block.querySelectorAll<HTMLImageElement>(
    "img[data-local]",
  )) {
    const local = required(img.dataset["local"], "local image path");
    img.loading = "lazy";
    if (!native && local === "kern-ridges.svg") {
      img.src = "/kern-ridges.svg";
      continue;
    }
    const parts = file.split("/").slice(0, -1);
    let invalid = false;
    for (const component of local.split("/")) {
      if (component === "..") {
        if (!parts.pop()) invalid = true;
      } else if (component !== ".") {
        try {
          parts.push(decodeURIComponent(component));
        } catch {
          invalid = true;
        }
      }
    }
    if (invalid) continue;
    const mime = required(
      local.toLowerCase().split(".").at(-1),
      'local.toLowerCase().split(".").at(-1)',
    );
    const type =
      "image/" + (mime === "svg" ? "svg+xml" : mime === "jpg" ? "jpeg" : mime);
    void readImage(root, parts.join("/"), local)
      .then((data) => {
        if (!alive) return;
        const url = URL.createObjectURL(new Blob([data], { type }));
        urls.push(url);
        img.src = url;
      })
      .catch(() => {
        img.title = "Image unavailable";
      });
  }
  return () => {
    alive = false;
    urls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
  };
}
