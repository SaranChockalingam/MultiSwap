import { put } from '@vercel/blob'
import { NextResponse } from 'next/server'

/**
 * Evidence upload for group members (stored URI is written on-chain by any member). Requires BLOB_READ_WRITE_TOKEN (Vercel Blob).
 * Set it in .env.local for local dev, or in Vercel project settings when deployed.
 */
export const runtime = 'nodejs'

/** Max request body ~4.5 MB on Vercel; we allow multiple files within that. */
const MAX_FILE_SIZE = 4 * 1024 * 1024 // 4 MB per file
const MAX_FILES = 10
const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]

export type EvidenceFile = { url: string; name: string; type: string }

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const existingManifestUrl = formData.get('existingManifestUrl') as string | null
    const files = formData.getAll('files') as File[]

    if (!files?.length) {
      return NextResponse.json({ error: 'No files provided' }, { status: 400 })
    }
    if (files.length > MAX_FILES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_FILES} files per upload` },
        { status: 400 }
      )
    }

    const existing: EvidenceFile[] = []
    if (existingManifestUrl?.startsWith('http')) {
      try {
        const res = await fetch(existingManifestUrl)
        if (res.ok) {
          const data = (await res.json()) as { files?: EvidenceFile[] }
          if (Array.isArray(data.files)) existing.push(...data.files)
        }
      } catch {
        // ignore
      }
    }

    const uploaded: EvidenceFile[] = []
    const prefix = `evidence/${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

    for (const file of files) {
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `File "${file.name}" exceeds ${MAX_FILE_SIZE / 1024 / 1024} MB` },
          { status: 400 }
        )
      }
      const type = file.type || 'application/octet-stream'
      if (!ALLOWED_TYPES.includes(type) && !type.startsWith('image/') && !type.startsWith('video/')) {
        return NextResponse.json(
          { error: `File type not allowed: ${file.name}. Use images or videos.` },
          { status: 400 }
        )
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
      const path = `${prefix}/${safeName}`
      const blob = await put(path, file, { access: 'public' })
      uploaded.push({ url: blob.url, name: file.name, type: file.type })
    }

    const manifest = { files: [...existing, ...uploaded] }
    const manifestBlob = new Blob([JSON.stringify(manifest)], {
      type: 'application/json',
    })
    const manifestPath = `${prefix}/manifest.json`
    const manifestUpload = await put(manifestPath, manifestBlob, { access: 'public' })

    return NextResponse.json({ manifestUrl: manifestUpload.url })
  } catch (err) {
    console.error('Evidence upload error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upload failed' },
      { status: 500 }
    )
  }
}
