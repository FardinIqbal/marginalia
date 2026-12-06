import { useState } from "react"

const TONES = 6

function toneOf(seed: string) {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (Math.imul(h, 31) + seed.charCodeAt(i)) | 0
  return Math.abs(h) % TONES
}

type Props = { title: string; author: string; src?: string; size?: "grid" | "thumb" }

export function Cover({ title, author, src, size = "grid" }: Props) {
  const [failed, setFailed] = useState<string | null>(null)
  if (src && failed !== src) {
    return (
      <span className="cover" data-size={size}>
        <img className="cover-image" src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />
      </span>
    )
  }
  return (
    <span className="cover cover-set" data-size={size} data-tone={toneOf(`${title}\n${author}`)} aria-hidden="true">
      <span className="cover-face">
        <span className="cover-title">{title}</span>
        <span className="cover-rule" />
        <span className="cover-author">{author}</span>
      </span>
    </span>
  )
}
