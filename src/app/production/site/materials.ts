import * as THREE from 'three'

/** Repeatable noise, so the hall looks the same on every visit. */
function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function texture(size: number, metres: number, colour: boolean, draw: (ctx: CanvasRenderingContext2D, rnd: () => number) => void, seed = 7) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  draw(canvas.getContext('2d')!, random(seed))
  const map = new THREE.CanvasTexture(canvas)
  if (colour) map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.setScalar(1 / metres)
  map.anisotropy = 8
  return map
}

const fill = (ctx: CanvasRenderingContext2D, colour: string) => {
  ctx.fillStyle = colour
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
}

const blotches = (ctx: CanvasRenderingContext2D, rnd: () => number, count: number, radius: number, colour: string) => {
  const size = ctx.canvas.width
  for (let i = 0; i < count; i += 1) {
    const x = rnd() * size
    const y = rnd() * size
    const r = radius * (0.4 + rnd())
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
        g.addColorStop(0, colour)
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2)
      }
    }
  }
}

const specks = (ctx: CanvasRenderingContext2D, rnd: () => number, count: number, size: number, tones: string[]) => {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = tones[Math.floor(rnd() * tones.length)]
    const s = size * (0.4 + rnd())
    ctx.fillRect(rnd() * ctx.canvas.width, rnd() * ctx.canvas.width, s, s)
  }
}

export const FLOOR_MAP = texture(1024, 8, true, (ctx, rnd) => {
  fill(ctx, '#aeb4b9')
  blotches(ctx, rnd, 40, 220, 'rgba(255,255,255,0.05)')
  blotches(ctx, rnd, 40, 200, 'rgba(60,70,80,0.035)')
  specks(ctx, rnd, 16000, 1.8, ['rgba(255,255,255,0.22)', 'rgba(70,78,88,0.2)'])
  ctx.strokeStyle = 'rgba(70,78,88,0.13)'
  for (let i = 0; i < 26; i += 1) {
    ctx.lineWidth = 0.6 + rnd()
    ctx.beginPath()
    const x = rnd() * 1024
    const y = rnd() * 1024
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rnd() - 0.5) * 220, y + (rnd() - 0.5) * 60)
    ctx.stroke()
  }
  // Saw-cut slab joint once per tile.
  ctx.fillStyle = 'rgba(60,68,78,0.4)'
  ctx.fillRect(0, 0, 1024, 2)
  ctx.fillRect(0, 0, 2, 1024)
})
export const FLOOR_ROUGH = texture(512, 8, false, (ctx, rnd) => {
  fill(ctx, '#8a8a8a')
  blotches(ctx, rnd, 70, 80, 'rgba(255,255,255,0.18)')
  blotches(ctx, rnd, 60, 70, 'rgba(0,0,0,0.2)')
}, 11)

const GALV = texture(512, 0.9, true, (ctx, rnd) => {
  fill(ctx, '#c9cfd5')
  // Zinc spangle: faint angular crystals.
  for (let i = 0; i < 900; i += 1) {
    const x = rnd() * 512
    const y = rnd() * 512
    const r = 8 + rnd() * 18
    const v = 175 + Math.floor(rnd() * 60)
    ctx.fillStyle = `rgba(${v},${v + 5},${v + 11},0.38)`
    ctx.beginPath()
    for (let k = 0; k < 5; k += 1) ctx.lineTo(x + Math.cos(k * 1.26 + rnd()) * r, y + Math.sin(k * 1.26 + rnd()) * r)
    ctx.fill()
  }
}, 3)
const BOARD = texture(512, 1.6, true, (ctx, rnd) => {
  fill(ctx, '#c4c3be')
  blotches(ctx, rnd, 40, 90, 'rgba(255,255,255,0.05)')
  blotches(ctx, rnd, 40, 80, 'rgba(105,100,88,0.045)')
  specks(ctx, rnd, 9000, 1.6, ['rgba(255,255,255,0.25)', 'rgba(96,90,78,0.22)'])
}, 5)
const WOOL = texture(512, 0.7, true, (ctx, rnd) => {
  fill(ctx, '#a89a6c')
  for (let i = 0; i < 9000; i += 1) {
    ctx.strokeStyle = ['rgba(222,208,142,0.35)', 'rgba(84,72,36,0.3)', 'rgba(190,172,104,0.4)'][i % 3]
    ctx.lineWidth = 0.8
    const x = rnd() * 512
    const y = rnd() * 512
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rnd() - 0.5) * 34, y + (rnd() - 0.5) * 14)
    ctx.stroke()
  }
}, 9)
const CLADDING = texture(512, 4, true, (ctx) => {
  fill(ctx, '#e3e7ea')
  for (let x = 0; x < 512; x += 32) {
    ctx.fillStyle = 'rgba(80,92,104,0.16)'
    ctx.fillRect(x, 0, 3, 512)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.fillRect(x + 4, 0, 3, 512)
  }
})
const HAZARD = texture(128, 0.4, true, (ctx) => {
  fill(ctx, '#f0b818')
  ctx.fillStyle = '#191b20'
  for (let x = -128; x < 128; x += 64) {
    ctx.beginPath()
    ctx.moveTo(x, 128)
    ctx.lineTo(x + 128, 0)
    ctx.lineTo(x + 160, 0)
    ctx.lineTo(x + 32, 128)
    ctx.fill()
  }
})
const WOOD = texture(256, 1, true, (ctx, rnd) => {
  fill(ctx, '#b48d5c')
  for (let i = 0; i < 90; i += 1) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(90,60,28,0.13)' : 'rgba(255,226,176,0.13)'
    ctx.fillRect(0, rnd() * 256, 256, 1 + rnd() * 3)
  }
})
const SCREEN = texture(256, 1, true, (ctx) => {
  fill(ctx, '#0b1430')
  ctx.fillStyle = '#e8edf5'
  ctx.fillRect(16, 18, 96, 14)
  ctx.fillStyle = '#5f7fb8'
  for (let i = 0; i < 5; i += 1) ctx.fillRect(16, 60 + i * 26, 70 + ((i * 41) % 60), 9)
  ctx.fillStyle = '#fdaa48'
  for (let i = 0; i < 7; i += 1) ctx.fillRect(168 + i * 11, 190 - ((i * 37) % 90), 7, 20 + ((i * 37) % 90))
})

const std = (color: string, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })
const paint = (color: string, roughness = 0.38) =>
  new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.28 })
const glow = (color: string, strength = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), toneMapped: false })

/** Plain finishes share these three materials and carry their colour in the geometry, so a whole machine is one or two draw calls. */
export const FINISH = {
  metal: std('#ffffff', 0.34, 0.78, { vertexColors: true }),
  paint: std('#ffffff', 0.4, 0.02, { vertexColors: true }),
  matte: std('#ffffff', 0.88, 0, { vertexColors: true }),
}

export const M = {
  ground: std('#a9adb0', 0.97),
  asphalt: std('#6d7378', 0.98),
  kerb: std('#c9ccce', 0.95),
  white: paint('#eef0f2', 0.5),
  concrete: std('#b4b3ae', 0.92),
  wet: std('#83827d', 0.45),
  rebar: std('#6f5344', 0.75, 0.3),
  sand: std('#cdb283', 1),
  gravel: std('#8f9194', 1),
  drywall: std('#d9d6ce', 0.9),
  tile: std('#8d9ea3', 0.25),
  membrane: std('#33689a', 0.5),
  porcelain: std('#fbfbfa', 0.15),
  mirror: std('#b9c9d1', 0.12),
  wrap: std('#dfe9ef', 0.16),
  teal: paint('#3f8f86', 0.5),
  lawn: std('#7f9b62', 1),
  arrow: std('#2f7a45', 0.8, 0, { polygonOffset: true, polygonOffsetFactor: -3 }),
  galv: std('#ffffff', 0.4, 0.72, { map: GALV }),
  steel: std('#c2c8ce', 0.26, 0.92),
  cast: std('#3b4048', 0.55, 0.45),
  black: std('#17191d', 0.55, 0.1),
  rubber: std('#101113', 0.92),
  robot: paint('#f2a516'),
  frame: paint('#1d2440', 0.45),
  grey: paint('#d5d9dd', 0.5),
  dark: paint('#4a525e', 0.5),
  orange: paint('#ee7a1a'),
  safety: paint('#f0b818', 0.5),
  red: paint('#c62824'),
  hazard: std('#ffffff', 0.6, 0, { map: HAZARD }),
  board: std('#ffffff', 0.88, 0, { map: BOARD, bumpMap: BOARD, bumpScale: 0.4 }),
  wool: std('#ffffff', 1, 0, { map: WOOL, bumpMap: WOOL, bumpScale: 2.5 }),
  wood: std('#ffffff', 0.85, 0, { map: WOOD }),
  kerf: std('#2b2822', 1),
  conduit: std('#8c939b', 0.6),
  cold: std('#2d6fc0', 0.45),
  hot: std('#c8443a', 0.45),
  waste: std('#e4e5e2', 0.5),
  boxes: std('#e98a2b', 0.6),
  pit: std('#767c83', 0.95),
  wall: std('#ffffff', 0.62, 0.05, { map: CLADDING }),
  column: std('#dfe3e6', 0.5, 0.15),
  line: std('#e2ae1c', 0.6, 0, { polygonOffset: true, polygonOffsetFactor: -2 }),
  aisle: std('#7f9a8d', 0.6, 0, { polygonOffset: true, polygonOffsetFactor: -1 }),
  glass: new THREE.MeshBasicMaterial({ color: '#e9f3fb' }),
  screen: new THREE.MeshBasicMaterial({ map: SCREEN }),
  lamp: glow('#ffffff', 2.2),
  green: glow('#27c37a', 1.2),
  amber: glow('#ffa51f', 1.4),
  spark: glow('#ffe7a8', 3),
  wire: new THREE.LineBasicMaterial({ color: '#30353d', transparent: true, opacity: 0.34 }),
  skin: std('#a8764f', 0.7),
  trousers: std('#232a3d', 0.9),
  shirt: std('#2f3a55', 0.9),
  vest: std('#e9a020', 0.75),
  reflect: std('#e9edf0', 0.3, 0.3),
  helmet: paint('#f4f5f6', 0.35),
}
