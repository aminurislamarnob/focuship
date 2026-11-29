import { SocialImage, socialImage } from "@/lib/social-image";

export const dynamic = "force-static";
export const { alt, size, contentType } = socialImage("Notes");

export default function Image() {
  return SocialImage({ eyebrow: "Focuship", title: "Notes", detail: "Prompts · Responses · Questions · Notes" });
}
