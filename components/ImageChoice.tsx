"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";

/** The option's picture: a .jpg in /public named exactly like the option. */
const imageSrc = (option: string) => `/${encodeURIComponent(option)}.jpg`;
const titleOf = (option: string) => option.replace("+", " + ");

/** Picture cards to pick one option from; each picture can be enlarged. */
export default function ImageChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  describedBy,
}: {
  label: string;
  options: readonly T[];
  value: T | "";
  onChange: (option: T) => void;
  /** id of the help text, if any. */
  describedBy?: string;
}) {
  const name = useId();
  const [enlarged, setEnlarged] = useState<T | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<T>>(new Set());

  return (
    <>
      <div role="radiogroup" aria-label={label} aria-describedby={describedBy} className="mt-1 grid grid-cols-2 gap-2">
        {options.map((option) => {
          const selected = value === option;
          return (
            <div key={option} className="relative">
              <label
                className={`flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border-2 transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-blue-600 ${
                  selected
                    ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name={name}
                  value={option}
                  checked={selected}
                  onChange={() => onChange(option)}
                  className="sr-only"
                />
                <span className="relative block aspect-video w-full bg-slate-100">
                  {missing.has(option) ? (
                    <span className="flex h-full items-center justify-center text-slate-500">No image</span>
                  ) : (
                    <Image
                      src={imageSrc(option)}
                      alt=""
                      fill
                      sizes="240px"
                      className="object-cover"
                      onError={() => setMissing((prev) => new Set(prev).add(option))}
                    />
                  )}
                  {selected && (
                    <span
                      aria-hidden
                      className="absolute top-1.5 left-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white shadow"
                    >
                      ✓
                    </span>
                  )}
                </span>
                <span className="flex flex-1 items-center justify-center p-2 text-center text-xs font-semibold text-slate-900">
                  {titleOf(option)}
                </span>
              </label>
              {/* Outside the label, so enlarging a picture doesn't select it. */}
              {!missing.has(option) && (
                <button
                  type="button"
                  onClick={() => setEnlarged(option)}
                  aria-label={`Enlarge image of ${titleOf(option)}`}
                  title="Enlarge image"
                  className="absolute top-1.5 right-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-slate-900/70 text-white transition-colors hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                    <circle cx="10.5" cy="10.5" r="6.5" />
                    <path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6" />
                  </svg>
                </button>
              )}
            </div>
          );
        })}
      </div>
      {enlarged && <Lightbox option={enlarged} onClose={() => setEnlarged(null)} />}
    </>
  );
}

/** Enlarged picture over the page. Closes with the button, Esc, or a click outside it. */
function Lightbox({ option, onClose }: { option: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = titleOf(option);

  // A modal <dialog> sits above everything, keeps focus inside and handles Esc.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-auto max-h-none max-w-none overflow-hidden rounded-2xl bg-slate-900 text-white backdrop:bg-black/80"
    >
      <div className="w-[min(92vw,1100px)]">
        <div className="flex items-center justify-between gap-3 px-4 py-2">
          <p className="text-sm font-semibold">{title}</p>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close image"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-lg hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          >
            <span aria-hidden>✕</span>
          </button>
        </div>
        <div className="relative aspect-video max-h-[80vh] w-full">
          <Image src={imageSrc(option)} alt={title} fill sizes="(max-width: 1200px) 92vw, 1100px" className="object-contain" />
        </div>
      </div>
    </dialog>
  );
}
