/**
 * Unsigned browser uploads to Cloudinary. Each upload names its preset and size limit.
 * All values are public (NEXT_PUBLIC_*), not secrets. When the cloud name or a preset is
 * missing, that upload is unavailable (null) and the UI falls back to a URL field.
 */
const CLOUDINARY_CLOUD_NAME =
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim() || "";

// Activity proof screenshots (preset stores files in srn-proofs); also used for profile photos.
const PROOF_PRESET =
  process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET?.trim() || "";

// Admin gallery photos (can be the same unsigned preset until a separate one exists).
const GALLERY_PRESET =
  process.env.NEXT_PUBLIC_CLOUDINARY_GALLERY_PRESET?.trim() || "";

const MB = 1024 * 1024;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export interface UploadTarget {
  preset: string;
  maxBytes: number;
}

function target(preset: string, maxBytes: number): UploadTarget | null {
  return CLOUDINARY_CLOUD_NAME && preset ? { preset, maxBytes } : null;
}

export const PROOF_UPLOAD = target(PROOF_PRESET, 5 * MB);
export const GALLERY_UPLOAD = target(GALLERY_PRESET, 10 * MB);
export const PROFILE_PHOTO_UPLOAD = target(PROOF_PRESET, 5 * MB);

export function formatMaxSize(upload: UploadTarget) {
  return `${Math.round(upload.maxBytes / MB)} MB`;
}

/** Error message for a file that may not be uploaded, or null when it is fine. */
export function validateImage(file: File, upload: UploadTarget): string | null {
  if (!IMAGE_TYPES.includes(file.type)) {
    return "Image must be a JPG, PNG or WEBP file.";
  }

  if (file.size > upload.maxBytes) {
    return `Image must be ${formatMaxSize(upload)} or smaller.`;
  }

  return null;
}

/** Uploads the image and returns its https URL (secure_url). */
export async function uploadImage(file: File, upload: UploadTarget): Promise<string> {
  const invalid = validateImage(file, upload);
  if (invalid) {
    throw new Error(invalid);
  }

  const body = new FormData();
  body.append("file", file);
  body.append("upload_preset", upload.preset);

  let response: Response;

  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`,
      { method: "POST", body }
    );
  } catch {
    throw new Error("Could not upload the image. Please check your connection and try again.");
  }

  const data = (await response.json().catch(() => null)) as {
    secure_url?: unknown;
    error?: { message?: unknown };
  } | null;

  if (!response.ok) {
    const message = data?.error?.message;
    throw new Error(
      typeof message === "string" && message
        ? `Image upload failed: ${message}`
        : "Image upload failed. Please try again."
    );
  }

  if (typeof data?.secure_url !== "string" || !data.secure_url.startsWith("https://")) {
    throw new Error("Image upload failed. Please try again.");
  }

  return data.secure_url;
}
