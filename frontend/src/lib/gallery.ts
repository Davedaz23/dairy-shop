import img1 from "@/images/img1.jpg";
import img2 from "@/images/img2.jpg";
import img3 from "@/images/img3.jpg";
import img4 from "@/images/img4.jpg";
import img5 from "@/images/img5.jpg";
import img6 from "@/images/img6.jpg";
import img7 from "@/images/img7.jpg";
import img8 from "@/images/img8.jpg";
import img9 from "@/images/img9.jpg";

export const gallery = [img1, img2, img3, img4, img5, img6, img7, img8, img9];
export const gallerySrc = gallery.map((image) => image.src);

export const heroImages = [img8, img9, img6, img2];
export const heroSrc = heroImages.map((image) => image.src);

function hash(seed: string): number {
  let value = 0;
  for (let i = 0; i < seed.length; i += 1) {
    value = (value * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(value);
}

export function pickProductImage(seed: string, imageUrl?: string | null): string {
  if (imageUrl) return imageUrl;
  return gallerySrc[hash(seed) % gallerySrc.length]!;
}

export function pickHeroImage(seed = ""): string {
  return heroSrc[hash(seed) % heroSrc.length]!;
}
