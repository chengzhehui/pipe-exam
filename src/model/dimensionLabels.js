// Drawing styles copied from three-demo Pipeline4DApp.vue.
import * as THREE from 'three'

function createTextLabelSprite(text, { fillStyle, strokeStyle, backgroundStyle, fontSize = 40 } = {}) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const horizontalPadding = 22
  const verticalPadding = 14
  context.font = `700 ${fontSize}px sans-serif`
  const textWidth = Math.ceil(context.measureText(text).width)
  canvas.width = textWidth + horizontalPadding * 2
  canvas.height = fontSize + verticalPadding * 2

  const nextContext = canvas.getContext('2d')
  nextContext.font = `700 ${fontSize}px sans-serif`
  nextContext.fillStyle = backgroundStyle
  nextContext.strokeStyle = strokeStyle
  nextContext.lineWidth = 2
  const radius = 14
  nextContext.beginPath()
  nextContext.moveTo(radius, 1)
  nextContext.lineTo(canvas.width - radius, 1)
  nextContext.quadraticCurveTo(canvas.width - 1, 1, canvas.width - 1, radius)
  nextContext.lineTo(canvas.width - 1, canvas.height - radius)
  nextContext.quadraticCurveTo(canvas.width - 1, canvas.height - 1, canvas.width - radius, canvas.height - 1)
  nextContext.lineTo(radius, canvas.height - 1)
  nextContext.quadraticCurveTo(1, canvas.height - 1, 1, canvas.height - radius)
  nextContext.lineTo(1, radius)
  nextContext.quadraticCurveTo(1, 1, radius, 1)
  nextContext.closePath()
  nextContext.fill()
  nextContext.stroke()
  nextContext.fillStyle = fillStyle
  nextContext.textBaseline = 'middle'
  nextContext.fillText(text, horizontalPadding, canvas.height / 2)

  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const sprite = new THREE.Sprite(material)
  sprite.renderOrder = 997
  sprite.userData.aspectRatio = canvas.height / canvas.width
  sprite.userData.canvasTexture = texture
  return sprite
}

export function createPipeLengthLabelSprite(text) {
  return createTextLabelSprite(text, {
    fillStyle: '#fef3c7',
    strokeStyle: 'rgba(148, 163, 184, 0.36)',
    backgroundStyle: 'rgba(15, 23, 42, 0.78)',
    fontSize: 38,
  })
}

export function createWeldCodeLabelSprite(text, colorHex = 0x475569) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const fontSize = 40
  const horizontalPadding = 8
  const verticalPadding = 8
  context.font = `700 ${fontSize}px sans-serif`
  const textWidth = Math.ceil(context.measureText(text).width)
  canvas.width = textWidth + horizontalPadding * 2
  canvas.height = fontSize + verticalPadding * 2

  const nextContext = canvas.getContext('2d')
  const color = new THREE.Color(colorHex)
  nextContext.font = `700 ${fontSize}px sans-serif`
  nextContext.textBaseline = 'middle'
  nextContext.lineJoin = 'round'
  nextContext.lineWidth = 6
  nextContext.strokeStyle = 'rgba(15, 23, 42, 0.72)'
  nextContext.strokeText(text, horizontalPadding, canvas.height / 2)
  nextContext.fillStyle = `#${color.getHexString()}`
  nextContext.fillText(text, horizontalPadding, canvas.height / 2)

  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const sprite = new THREE.Sprite(material)
  sprite.renderOrder = 998
  sprite.userData.aspectRatio = canvas.height / canvas.width
  sprite.userData.canvasTexture = texture
  sprite.userData.colorHex = colorHex
  return sprite
}

