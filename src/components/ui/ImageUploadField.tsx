"use client";

import { ChangeEvent, useRef, useState } from "react";

import {
  formatMaxSize,
  IMAGE_TYPES,
  uploadImage,
  UploadTarget,
  validateImage,
} from "@/lib/cloudinary";
import { safeHttpUrl } from "@/services/activity.service";

/**
 * Upload button + preview for an image URL field (admin gallery, profile photo).
 * The URL field itself stays in the form; a successful upload fills it in.
 * Renders nothing when the upload target is not configured.
 */
export default function ImageUploadField({
  upload,
  value,
  onUploaded,
  onUploadingChange,
  disabled = false,
  label = "Upload a photo",
  showPreview = true,
}: {
  upload: UploadTarget | null;
  value: string;
  onUploaded: (url: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
  label?: string;
  /** Off when the form already shows its own preview of the URL. */
  showPreview?: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [inputKey, setInputKey] = useState(0);
  // Ignores a slow upload that finishes after a newer one was started.
  const uploadSeq = useRef(0);
  const preview = showPreview ? safeHttpUrl(value) : null;

  if (!upload) {
    return preview ? <Preview url={preview} /> : null;
  }

  function setBusy(busy: boolean) {
    setUploading(busy);
    onUploadingChange?.(busy);
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError("");
    if (!file || !upload) return;

    const invalid = validateImage(file, upload);
    if (invalid) {
      setError(invalid);
      setInputKey((key) => key + 1);
      return;
    }

    const seq = ++uploadSeq.current;
    try {
      setBusy(true);
      const url = await uploadImage(file, upload);
      if (seq === uploadSeq.current) onUploaded(url);
    } catch (err) {
      if (seq === uploadSeq.current) {
        setError(err instanceof Error ? err.message : "Image upload failed.");
      }
    } finally {
      if (seq === uploadSeq.current) {
        setBusy(false);
        setInputKey((key) => key + 1);
      }
    }
  }

  return (
    <div className="space-y-2">
      {preview && <Preview url={preview} />}

      <label className="block">
        <span className="mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-gray-500">
          {label}
        </span>
        <input
          key={inputKey}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          onChange={handleFile}
          disabled={disabled || uploading}
          aria-label={label}
          className="block w-full cursor-pointer rounded-xl border border-dashed border-gray-300 px-4 py-3 text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-orange-50 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>

      <p className="text-xs text-gray-500" aria-live="polite">
        {uploading
          ? "Uploading image..."
          : `JPG, PNG or WEBP, max ${formatMaxSize(upload)}. Or paste an image URL.`}
      </p>

      {error && (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Preview({ url }: { url: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt="Selected image preview"
      className="h-32 w-full max-w-[16rem] rounded-xl border border-gray-200 object-cover"
    />
  );
}
