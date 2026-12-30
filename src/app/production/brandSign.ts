import { useEffect, useState } from 'react'
import * as THREE from 'three'

/** Width / height of the cropped UNI QUBE mark after the white field is removed. */
export const BRAND_ASPECT = 566 / 421

const LOGO_SRC = '/UniQube_Logo.png'

let pending: Promise<THREE.CanvasTexture> | null = null

function cropLogo(img: HTMLImageElement) {
  const source = document.createElement('canvas')
  source.width = img.naturalWidth
  source.height = img.naturalHeight
  const ctx = source.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const image = ctx.getImageData(0, 0, source.width, source.height)
  const px = image.data
  let minX = source.width
  let minY = source.height
  let maxX = 0
  let maxY = 0
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const i = (y * source.width + x) * 4
      const light = Math.min(px[i], px[i + 1], px[i + 2])
      if (light > 248) px[i + 3] = 0
      else if (light > 230) px[i + 3] = Math.round(px[i + 3] * (1 - (light - 230) / 18))
      if (px[i + 3] > 12) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }
  ctx.putImageData(image, 0, 0)
  const pad = 8
  minX = Math.max(0, minX - pad)
  minY = Math.max(0, minY - pad)
  maxX = Math.min(source.width - 1, maxX + pad)
  maxY = Math.min(source.height - 1, maxY + pad)
  const crop = document.createElement('canvas')
  crop.width = maxX - minX + 1
  crop.height = maxY - minY + 1
  crop.getContext('2d')!.drawImage(source, minX, minY, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return crop
}

function loadBrandTexture() {
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => {
        const texture = new THREE.CanvasTexture(cropLogo(img))
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 8
        texture.needsUpdate = true
        resolve(texture)
      }
      img.onerror = () => reject(new Error('Could not load the UNIQUBE logo'))
      img.src = LOGO_SRC
    })
  }
  return pending
}

/** Wall sign that shows the product logo once the PNG has loaded. */
export function useBrandSign() {
  const [material] = useState(
    () =>
      new THREE.MeshStandardMaterial({
        transparent: true,
        roughness: 0.7,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
  )
  useEffect(() => {
    let live = true
    void loadBrandTexture()
      .then((map) => {
        if (!live) return
        material.map = map
        material.needsUpdate = true
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [material])
  return material
}
