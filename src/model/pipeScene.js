import * as THREE from 'three'
import { getRenderRadiusFromDn } from './pipeSpecs.js'

const TYPE_COLORS = {
  pipe: 0x0f8ccf,
  elbow: 0xf59e0b,
  branch: 0xec4899,
  olet: 0xec4899,
  'olet-marker': 0xec4899,
  reducer: 0xa78bfa,
  'teed-reducer': 0xc084fc,
  'teed-elbow': 0xfbbf24,
  flange: 0xf97316,
  valve: 0xef4444,
  'angle-valve': 0xdc2626,
  'three-way-valve': 0xb91c1c,
  'four-way-valve': 0x991b1b,
  instrument: 0x06b6d4,
  'misc-component': 0x8b5cf6,
  trap: 0x78716c,
  filter: 0x0d9488,
  'flow-arrow': 0xff7a00,
  cap: 0xb8ad72,
  weld: 0x16a34a,
  gasket: 0x64748b,
  equipment: 0x14b8a6,
  component: 0x94a3b8,
}

const WELD_POINT_TYPE_COLORS = {
  S: 0x16a34a,
  F: 0xdc2626,
}

const reusable = {
  direction: new THREE.Vector3(),
  quaternion: new THREE.Quaternion(),
  matrix: new THREE.Matrix4(),
  yAxis: new THREE.Vector3(0, 1, 0),
  zAxis: new THREE.Vector3(0, 0, 1),
}

export function createPipeSceneModel(model, transform = {}) {
  const root = new THREE.Group()
  root.name = model.pipelineName || 'idf-pipeline'
  root.userData.model = model

  const bounds = computeBounds(model)
  const center = transform.center || bounds.center
  const maxDim = Math.max(transform.maxDim || bounds.size.x, transform.maxDim || bounds.size.y, transform.maxDim || bounds.size.z, 1)
  const scale = transform.scale || 100 / maxDim
  const defaultRadius = Math.max(0.06, maxDim * scale * 0.0008)
  const getRadius = (dn) => getRenderRadiusFromDn(dn, scale, defaultRadius)

  const toWorld = (point) => new THREE.Vector3(
    (point[0] - center.x) * scale,
    (point[2] - center.z) * scale,
    -(point[1] - center.y) * scale,
  )
  const toWorldDirection = (direction) => new THREE.Vector3(
    direction[0],
    direction[2],
    -direction[1],
  ).normalize()
  root.userData.toWorld = toWorld
  root.userData.toWorldDirection = toWorldDirection
  root.userData.defaultRadius = defaultRadius

  const renderComponents = model.components.filter((component) => !component.hideInModel)
  const renderSymbolComponents = model.symbolComponents.filter((component) => !component.hideInModel)
  const componentById = new Map(renderComponents.map((component) => [component.id, component]))
  const connectionRefsByPoint = buildConnectionRefs(renderComponents)

  const segmentGroup = new THREE.Group()
  segmentGroup.name = 'segments'
  root.add(segmentGroup)

  componentById.forEach((component) => {
    if (component.type !== 'elbow' || !component.segments || component.segments.length < 2) {
      return
    }
    const mesh = createElbowMesh(component, getRadius(component.spec), toWorld)
    if (mesh) {
      segmentGroup.add(mesh)
    }
  })
  componentById.forEach((component) => {
    if (component.type !== 'reducer' || !component.start || !component.end) {
      return
    }
    const mesh = createReducerMesh(component, getRadius, toWorld)
    if (mesh) {
      segmentGroup.add(mesh)
    }
  })
  componentById.forEach((component) => {
    if (component.type === 'cap' && component.start && component.end) {
      const mesh = createCapMesh(component, getRadius(component.spec), toWorld, connectionRefsByPoint)
      if (mesh) segmentGroup.add(mesh)
    } else if (component.type === 'flange' && component.start && component.end) {
      const mesh = createFlangeMesh(component, getRadius(component.spec), toWorld, connectionRefsByPoint)
      if (mesh) segmentGroup.add(mesh)
    } else if (component.type === 'valve' && component.start && component.end) {
      const mesh = createValveMesh(component, getRadius(component.spec), toWorld)
      if (mesh) segmentGroup.add(mesh)
    } else if (isCustomMultiLineType(component.type) && component.start && component.end) {
      const mesh = createPairedComponentMesh(component, getRadius(component.spec), toWorld, connectionRefsByPoint)
      if (mesh) segmentGroup.add(mesh)
    }
  })

  const straightSegmentGroups = new Map()
  model.segments.forEach((segment) => {
    if (segment.type === 'weld') {
      return
    }
    const component = componentById.get(segment.componentId)
    if (!component) {
      return
    }
    if (component?.type === 'elbow' && component.segments?.length >= 2) {
      return
    }
    if (component?.type === 'reducer') {
      return
    }
    if (['cap', 'flange', 'valve'].includes(component?.type) || isCustomMultiLineType(component?.type)) {
      return
    }
    const start = toWorld(segment.start)
    const end = toWorld(segment.end)
    const length = start.distanceTo(end)
    if (length <= 1e-6) {
      return
    }
    const radius = getRadius(segment.spec)
    const type = segment.type || 'component'
    if (!straightSegmentGroups.has(type)) {
      straightSegmentGroups.set(type, [])
    }
    straightSegmentGroups.get(type).push({
      segment,
      component,
      start,
      end,
      length,
      radius,
    })
  })
  createInstancedStraightSegments(straightSegmentGroups, transform.preserveComponentBoundaries).forEach((mesh) => {
    segmentGroup.add(mesh)
  })

  const symbolGroup = new THREE.Group()
  symbolGroup.name = 'symbols'
  root.userData.symbolGroup = symbolGroup
  root.userData.weldSymbolObjects = []
  root.add(symbolGroup)
  const weldSymbols = createWeldInstancedSymbols(renderSymbolComponents, defaultRadius, getRadius, toWorld, toWorldDirection)
  if (weldSymbols) {
    symbolGroup.add(weldSymbols)
    root.userData.weldSymbolObjects.push(weldSymbols)
  }
  const oletWeldGroup = createOletWeldSymbols(renderSymbolComponents, defaultRadius, toWorld, toWorldDirection)
  if (oletWeldGroup) {
    symbolGroup.add(oletWeldGroup)
    root.userData.weldSymbolObjects.push(oletWeldGroup)
  }
  renderSymbolComponents.forEach((component) => {
    if (component.type === 'weld') {
      return
    }
    if (component.type === 'gasket' && component.start && component.end) {
      return
    }
    const symbol = createComponentSymbol(component, defaultRadius, getRadius(component.spec), toWorld)
    if (symbol) {
      if (component.type === 'flow-arrow' && component.direction) {
        reusable.quaternion.setFromUnitVectors(reusable.yAxis, toWorldDirection(component.direction))
        symbol.quaternion.copy(reusable.quaternion)
      } else if (component.type === 'instrument' && component.direction && !component.end && !component.segments?.length) {
        reusable.quaternion.setFromUnitVectors(reusable.yAxis, toWorldDirection(component.direction))
        symbol.quaternion.copy(reusable.quaternion)
      }
      symbolGroup.add(symbol)
    }
  })

  root.userData.bounds = new THREE.Box3().setFromObject(root)
  return root
}

function createInstancedStraightSegments(straightSegmentGroups, preserveComponentBoundaries = false) {
  const meshes = []
  straightSegmentGroups.forEach((rawEntries, type) => {
    const entries = type === 'pipe' && !preserveComponentBoundaries ? mergeContinuousPipeEntries(rawEntries) : rawEntries
    if (!entries.length) {
      return
    }
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false)
    geometry.computeBoundingBox()
    const mesh = new THREE.InstancedMesh(geometry, getMaterial(type), entries.length)
    mesh.name = `${type}-segments-instanced`
    mesh.userData.kind = 'instanced-segment'
    mesh.userData.instanceComponentIds = []
    mesh.userData.componentsByInstance = []
    mesh.userData.segmentsByInstance = []
    entries.forEach((entry, index) => {
      const center = new THREE.Vector3().copy(entry.start).add(entry.end).multiplyScalar(0.5)
      reusable.direction.copy(entry.end).sub(entry.start).normalize()
      reusable.quaternion.setFromUnitVectors(reusable.yAxis, reusable.direction)
      reusable.matrix.compose(
        center,
        reusable.quaternion,
        new THREE.Vector3(entry.radius, entry.length, entry.radius),
      )
      mesh.setMatrixAt(index, reusable.matrix)
      mesh.userData.instanceComponentIds[index] = entry.segment.componentId
      if (entry.componentIds?.length) {
        mesh.userData.instanceComponentIdSets ||= []
        mesh.userData.instanceComponentIdSets[index] = entry.componentIds
      }
      mesh.userData.componentsByInstance[index] = entry.component
      mesh.userData.segmentsByInstance[index] = entry.segment
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere?.()
    meshes.push(mesh)
  })
  return meshes
}

function mergeContinuousPipeEntries(entries) {
  const groups = new Map()
  entries.forEach((entry, index) => {
    const groupKey = entry.component?.materialUniqueGroupId || entry.component?.pipeGroupId || entry.segment?.componentId || `entry-${index}`
    const specKey = `${groupKey}|${entry.segment?.spec || entry.component?.spec || ''}|${entry.radius.toFixed(6)}`
    if (!groups.has(specKey)) {
      groups.set(specKey, [])
    }
    groups.get(specKey).push(entry)
  })
  const merged = []
  groups.forEach((groupEntries) => {
    const runs = mergePipeEntryGroup(groupEntries)
    merged.push(...runs)
  })
  return merged
}

function mergePipeEntryGroup(entries) {
  const remaining = new Set(entries.map((_, index) => index))
  const runs = []
  while (remaining.size) {
    const firstIndex = remaining.values().next().value
    remaining.delete(firstIndex)
    const run = [entries[firstIndex]]
    let expanded = true
    while (expanded) {
      expanded = false
      for (const index of [...remaining]) {
        if (canJoinPipeRun(run, entries[index])) {
          run.push(entries[index])
          remaining.delete(index)
          expanded = true
        }
      }
    }
    runs.push(createMergedPipeEntry(run))
  }
  return runs
}

function canJoinPipeRun(run, candidate) {
  return run.some((entry) => {
    return areParallelVectors(entry.start, entry.end, candidate.start, candidate.end)
      && areCollinearPoints(entry.start, entry.end, candidate.start)
      && areCollinearPoints(entry.start, entry.end, candidate.end)
      && (
        sameWorldPoint(entry.start, candidate.start)
        || sameWorldPoint(entry.start, candidate.end)
        || sameWorldPoint(entry.end, candidate.start)
        || sameWorldPoint(entry.end, candidate.end)
        || overlappingOnAxis(entry.start, entry.end, candidate.start, candidate.end)
      )
  })
}

function createMergedPipeEntry(run) {
  if (run.length === 1) {
    const only = run[0]
    return {
      ...only,
      componentIds: [only.segment.componentId].filter(Boolean),
    }
  }
  const axis = new THREE.Vector3().subVectors(run[0].end, run[0].start).normalize()
  const origin = run[0].start
  const points = run.flatMap((entry) => [entry.start, entry.end])
  let minT = Infinity
  let maxT = -Infinity
  points.forEach((point) => {
    const t = new THREE.Vector3().subVectors(point, origin).dot(axis)
    minT = Math.min(minT, t)
    maxT = Math.max(maxT, t)
  })
  const start = new THREE.Vector3().copy(origin).addScaledVector(axis, minT)
  const end = new THREE.Vector3().copy(origin).addScaledVector(axis, maxT)
  const componentIds = [...new Set(run.map((entry) => entry.segment.componentId).filter(Boolean))]
  return {
    ...run[0],
    start,
    end,
    length: start.distanceTo(end),
    componentIds,
    segment: {
      ...run[0].segment,
      id: `${run[0].component?.materialUniqueGroupId || run[0].segment.id || run[0].segment.componentId}:visual`,
      componentId: componentIds[0] || run[0].segment.componentId,
      start: run[0].segment.start,
      end: run[run.length - 1].segment.end,
      visualComponentIds: componentIds,
    },
  }
}

function areParallelVectors(firstStart, firstEnd, secondStart, secondEnd) {
  const first = new THREE.Vector3().subVectors(firstEnd, firstStart).normalize()
  const second = new THREE.Vector3().subVectors(secondEnd, secondStart).normalize()
  return Math.abs(first.dot(second)) > 0.999
}

function areCollinearPoints(lineStart, lineEnd, point) {
  const axis = new THREE.Vector3().subVectors(lineEnd, lineStart)
  const length = axis.length()
  if (length <= 1e-9) {
    return false
  }
  axis.normalize()
  const offset = new THREE.Vector3().subVectors(point, lineStart)
  const projected = axis.clone().multiplyScalar(offset.dot(axis))
  return offset.sub(projected).length() <= 1e-5
}

function sameWorldPoint(first, second) {
  return first.distanceToSquared(second) <= 1e-10
}

function overlappingOnAxis(firstStart, firstEnd, secondStart, secondEnd) {
  const axis = new THREE.Vector3().subVectors(firstEnd, firstStart)
  const length = axis.length()
  if (length <= 1e-9) {
    return false
  }
  axis.normalize()
  const a0 = 0
  const a1 = length
  const b0 = new THREE.Vector3().subVectors(secondStart, firstStart).dot(axis)
  const b1 = new THREE.Vector3().subVectors(secondEnd, firstStart).dot(axis)
  const minB = Math.min(b0, b1)
  const maxB = Math.max(b0, b1)
  return Math.max(a0, minB) <= Math.min(a1, maxB) + 1e-5
}

function computeBounds(model) {
  const box = new THREE.Box3()
  const addPoint = (point) => {
    if (point) {
      box.expandByPoint(new THREE.Vector3(point[0], point[1], point[2]))
    }
  }
  model.components.filter((component) => !component.hideInModel).forEach((component) => {
    addPoint(component.start)
    addPoint(component.end)
  })
  if (box.isEmpty()) {
    box.expandByPoint(new THREE.Vector3(-1, -1, -1))
    box.expandByPoint(new THREE.Vector3(1, 1, 1))
  }
  return {
    box,
    center: box.getCenter(new THREE.Vector3()),
    size: box.getSize(new THREE.Vector3()),
  }
}

function buildConnectionRefs(components) {
  const refsByPoint = new Map()
  components.forEach((component) => {
    addConnectionRef(refsByPoint, component.start, component, 'start')
    addConnectionRef(refsByPoint, component.end, component, 'end')
  })
  return refsByPoint
}

function addConnectionRef(refsByPoint, point, component, role) {
  if (!point) {
    return
  }
  const key = pointKey(point)
  if (!refsByPoint.has(key)) {
    refsByPoint.set(key, [])
  }
  refsByPoint.get(key).push({ component, role })
}

function pointKey(point) {
  return point.map((value) => Number(value).toFixed(3)).join(',')
}

const materialCache = new Map()

function getMaterial(type, options = {}) {
  const key = type || 'component'
  const cacheKey = [
    key,
    options.side || THREE.FrontSide,
    options.depthTest === false ? 'no-depth-test' : 'depth-test',
    options.depthWrite === false ? 'no-depth-write' : 'depth-write',
    options.vertexColors ? 'vertex-colors' : 'solid',
  ].join('|')
  if (!materialCache.has(cacheKey)) {
    const material = new THREE.MeshStandardMaterial({
      color: options.vertexColors ? 0xffffff : (TYPE_COLORS[key] || TYPE_COLORS.component),
      roughness: 0.36,
      metalness: 0.12,
      side: options.side || THREE.FrontSide,
      depthTest: options.depthTest !== false,
      depthWrite: options.depthWrite !== false,
      vertexColors: !!options.vertexColors,
    })
    material.userData.sharedMaterial = true
    materialCache.set(cacheKey, material)
  }
  return materialCache.get(cacheKey)
}

function createElbowMesh(component, radius, toWorld) {
  const points = component.segments
    .flatMap((segment, index) => (index === 0 ? [segment.start, segment.end] : [segment.end]))
    .filter(Boolean)
    .map((point) => toWorld(point))
  if (points.length < 3) {
    return null
  }
  const curve = new THREE.QuadraticBezierCurve3(points[0], points[1], points.at(-1))
  const geometry = new THREE.TubeGeometry(curve, 32, radius, 18, false)
  const mesh = new THREE.Mesh(geometry, getMaterial(component.type))
  mesh.name = `elbow-${component.id}`
  mesh.userData.kind = 'fitting'
  mesh.userData.componentId = component.id
  mesh.userData.component = component
  return mesh
}

function createReducerMesh(component, getRadius, toWorld) {
  const start = toWorld(component.start)
  const end = toWorld(component.end)
  const axis = getReducerAxis(start, end)
  if (!axis) {
    return null
  }
  const startRadius = getRadius(component.startSpec || component.spec)
  const endRadius = getRadius(component.endSpec || component.spec)
  const geometry = createFrustumBetweenPoints(start, end, startRadius, endRadius, axis, 32)
  const mesh = new THREE.Mesh(geometry, getMaterial(component.type, { side: THREE.DoubleSide }))
  mesh.name = `${component.reducerKind || 'reducer'}-${component.id}`
  mesh.userData.kind = 'fitting'
  mesh.userData.componentId = component.id
  mesh.userData.component = component
  return mesh
}

function createCapMesh(component, radius, toWorld, connectionRefsByPoint) {
  const pose = getCapPose(component, connectionRefsByPoint)
  if (!pose) {
    return null
  }
  const start = toWorld(pose.base)
  const end = toWorld(pose.tip)
  const direction = new THREE.Vector3().subVectors(end, start)
  if (direction.length() <= 1e-6) {
    return null
  }
  direction.normalize()
  const capRadius = radius
  const group = new THREE.Group()
  group.name = `cap-${component.id}`
  addComponentMesh(group, new THREE.SphereGeometry(capRadius, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), getMaterial(component.type), component, 'fitting', start, direction)
  return group
}

function getCapPose(component, connectionRefsByPoint) {
  const startRefs = connectionRefsByPoint.get(pointKey(component.start)) || []
  const endRefs = connectionRefsByPoint.get(pointKey(component.end)) || []
  const startConnected = startRefs.some((ref) => ref.component.id !== component.id)
  const endConnected = endRefs.some((ref) => ref.component.id !== component.id)
  if (startConnected && !endConnected) {
    return { base: component.start, tip: component.end }
  }
  if (endConnected && !startConnected) {
    return { base: component.end, tip: component.start }
  }
  return { base: component.start, tip: component.end }
}

function createFlangeMesh(component, radius, toWorld, connectionRefsByPoint) {
  const pose = getFlangePose(component, connectionRefsByPoint)
  const facePoint = toWorld(pose.face)
  const weldPoint = toWorld(pose.weld)
  const axis = new THREE.Vector3().subVectors(weldPoint, facePoint)
  const length = axis.length()
  if (length <= 1e-6) {
    return null
  }
  axis.normalize()
  const group = new THREE.Group()
  group.name = `flange-${component.id}`
  const material = getMaterial(component.type)
  if (component.identifier === 107) {
    const center = new THREE.Vector3().copy(facePoint).add(weldPoint).multiplyScalar(0.5)
    addComponentMesh(group, new THREE.CylinderGeometry(radius * 1.72, radius * 1.72, length, 36), material, component, 'fitting', center, axis)
    return group
  }
  const faceLength = Math.min(Math.max(length * 0.28, radius * 0.42), length * 0.44)
  const faceRadius = radius * 1.72
  const neckLargeRadius = radius * 1.2
  const neckSmallRadius = radius * 1.02
  const faceCenter = new THREE.Vector3().copy(facePoint).addScaledVector(axis, faceLength * 0.5)
  const neckStart = new THREE.Vector3().copy(facePoint).addScaledVector(axis, faceLength)
  const neckEnd = new THREE.Vector3().copy(weldPoint).addScaledVector(axis, -Math.min(radius * 0.12, length * 0.08))
  const pipeCenter = new THREE.Vector3().copy(facePoint).add(weldPoint).multiplyScalar(0.5)

  addComponentMesh(group, new THREE.CylinderGeometry(faceRadius, faceRadius, faceLength, 36), material, component, 'fitting', faceCenter, axis)
  addComponentMesh(group, new THREE.CylinderGeometry(radius * 0.98, radius * 0.98, length, 28), material, component, 'fitting', pipeCenter, axis)
  const neckLength = neckStart.distanceTo(neckEnd)
  if (neckLength > 1e-6) {
    const neckCenter = new THREE.Vector3().copy(neckStart).add(neckEnd).multiplyScalar(0.5)
    const neckGeometry = new THREE.CylinderGeometry(neckSmallRadius, neckLargeRadius, neckLength, 36, 1, false)
    addComponentMesh(group, neckGeometry, material, component, 'fitting', neckCenter, axis)
  }
  return group
}

function getFlangePose(component, connectionRefsByPoint) {
  const startRefs = connectionRefsByPoint.get(pointKey(component.start)) || []
  const endRefs = connectionRefsByPoint.get(pointKey(component.end)) || []
  const startHasGasket = startRefs.some((ref) => isGasketLike(ref.component, component.id))
  const endHasGasket = endRefs.some((ref) => isGasketLike(ref.component, component.id))
  if (startHasGasket && !endHasGasket) {
    return { face: component.start, weld: component.end }
  }
  if (endHasGasket && !startHasGasket) {
    return { face: component.end, weld: component.start }
  }
  return { face: component.start, weld: component.end }
}

function isGasketLike(component, selfId) {
  return component
    && component.id !== selfId
    && (component.type === 'gasket' || component.identifier === 110 || /垫片|gasket/i.test(component.materialDescription || ''))
}

function createValveMesh(component, radius, toWorld) {
  const start = toWorld(component.start)
  const end = toWorld(component.end)
  const axis = new THREE.Vector3().subVectors(end, start)
  const length = axis.length()
  if (length <= 1e-6) {
    return null
  }
  axis.normalize()
  const center = new THREE.Vector3().copy(start).add(end).multiplyScalar(0.5)
  const stemDirection = getStemDirection(axis)
  const group = new THREE.Group()
  group.name = `valve-${component.id}`
  const material = getMaterial(component.type)
  const flangeThickness = Math.min(Math.max(radius * 0.42, length * 0.12), length * 0.25)
  const bodyRadius = radius * 1.45
  const bodyLength = Math.max(length * 0.68, Math.min(length * 0.82, radius * 0.72))
  const bodyGeometry = new THREE.SphereGeometry(bodyRadius, 28, 14)
  bodyGeometry.scale(1, bodyLength / (bodyRadius * 2), 1)
  addComponentMesh(group, bodyGeometry, material, component, 'fitting', center, axis)
  addComponentMesh(group, new THREE.CylinderGeometry(radius * 1.02, radius * 1.02, length, 28), material, component, 'fitting', center, axis)
  addComponentMesh(group, new THREE.CylinderGeometry(radius * 1.68, radius * 1.68, flangeThickness, 36), material, component, 'fitting', new THREE.Vector3().copy(start).addScaledVector(axis, flangeThickness * 0.5), axis)
  addComponentMesh(group, new THREE.CylinderGeometry(radius * 1.68, radius * 1.68, flangeThickness, 36), material, component, 'fitting', new THREE.Vector3().copy(end).addScaledVector(axis, -flangeThickness * 0.5), axis)
  const stemHeight = Math.max(radius * 2.45, length * 0.22)
  const stemCenter = new THREE.Vector3().copy(center).addScaledVector(stemDirection, radius * 1.25 + stemHeight * 0.5)
  addComponentMesh(group, new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, stemHeight, 14), material, component, 'fitting', stemCenter, stemDirection)
  const wheelCenter = new THREE.Vector3().copy(center).addScaledVector(stemDirection, radius * 1.25 + stemHeight)
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.58, radius * 0.05, 8, 36), material)
  wheel.position.copy(wheelCenter)
  reusable.quaternion.setFromUnitVectors(reusable.zAxis, stemDirection)
  wheel.quaternion.copy(reusable.quaternion)
  assignComponentData(wheel, component, 'fitting')
  group.add(wheel)
  return group
}

function createPairedComponentMesh(component, radius, toWorld, connectionRefsByPoint = new Map()) {
  const segmentPairs = getComponentSegmentPairs(component, toWorld)
  expandAngleValveSegmentPairs(component, segmentPairs, radius, toWorld, connectionRefsByPoint)
  if (!segmentPairs.length) {
    return null
  }
  const group = new THREE.Group()
  group.name = `${component.type}-${component.id}`
  const material = getMaterial(component.type)
  const bodyRadius = getMultiLineBodyRadius(component.type, radius)
  const lineRadius = Math.max(radius * 0.72, bodyRadius * 0.42)

  if (component.type === 'filter') {
    addFilterComponentGeometry(group, segmentPairs, radius, bodyRadius, lineRadius, material, component)
    return group
  }

  segmentPairs.forEach((segment) => {
    addCylinderBetweenPoints(group, segment.start, segment.end, lineRadius, material, component, 'fitting', 24)
  })

  const bodyCenter = getSharedSegmentPoint(segmentPairs)
    || getSegmentPairsCenter(segmentPairs)
  if (component.type === 'trap') {
    const mainAxis = getPairedComponentAxis(segmentPairs, bodyCenter)
    const bodyLength = Math.max(bodyRadius * 2.35, radius * 2.8)
    addComponentMesh(
      group,
      new THREE.CylinderGeometry(bodyRadius * 0.82, bodyRadius * 0.82, bodyLength, 28),
      material,
      component,
      'fitting',
      bodyCenter,
      mainAxis,
    )
    const drainDirection = getPairedComponentBodyDirection(segmentPairs, bodyCenter)
    addComponentMesh(
      group,
      new THREE.CylinderGeometry(radius * 0.34, radius * 0.52, bodyRadius * 1.75, 18),
      material,
      component,
      'fitting',
      new THREE.Vector3().copy(bodyCenter).addScaledVector(drainDirection, bodyRadius * 0.75),
      drainDirection,
    )
  } else if (['angle-valve', 'three-way-valve', 'four-way-valve', 'instrument'].includes(component.type)) {
    const mainAxis = getPairedComponentAxis(segmentPairs, bodyCenter)
    const instrumentBody = component.type === 'instrument'
      ? getInstrumentBodyDimensions(segmentPairs, bodyCenter, bodyRadius, lineRadius)
      : null
    const controlBodyRadius = instrumentBody?.crossRadius || bodyRadius
    if (component.type === 'angle-valve') {
      addComponentMesh(group, new THREE.SphereGeometry(bodyRadius, 28, 14), material, component, 'fitting', bodyCenter)
    } else {
      const bodyGeometry = instrumentBody
        ? new THREE.BoxGeometry(instrumentBody.crossSize, instrumentBody.axialSize, instrumentBody.crossSize)
        : new THREE.BoxGeometry(bodyRadius * 1.65, bodyRadius * 1.65, bodyRadius * 1.65)
      addComponentMesh(group, bodyGeometry, material, component, 'fitting', bodyCenter, mainAxis)
    }
    if (component.type === 'instrument') {
      const dialDirection = getStemDirection(mainAxis)
      const dialRadius = controlBodyRadius * 0.7
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(dialRadius, dialRadius, Math.max(radius * 0.18, lineRadius * 0.16), 28), material)
      dial.position.copy(bodyCenter).addScaledVector(dialDirection, controlBodyRadius * 1.05)
      reusable.quaternion.setFromUnitVectors(reusable.yAxis, dialDirection)
      dial.quaternion.copy(reusable.quaternion)
      assignComponentData(dial, component, 'fitting')
      group.add(dial)
    }
    const stemDirection = getStemDirection(getDominantAxis(segmentPairs[0].start, segmentPairs.at(-1).end))
    const stemHeight = controlBodyRadius * 1.25
    addComponentMesh(
      group,
      new THREE.CylinderGeometry(Math.max(radius * 0.16, controlBodyRadius * 0.08), Math.max(radius * 0.16, controlBodyRadius * 0.08), stemHeight, 14),
      material,
      component,
      'fitting',
      new THREE.Vector3().copy(bodyCenter).addScaledVector(stemDirection, controlBodyRadius + stemHeight * 0.5),
      stemDirection,
    )
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(Math.max(radius * 0.32, controlBodyRadius * 0.42), Math.max(radius * 0.045, controlBodyRadius * 0.025), 8, 30), material)
    wheel.position.copy(bodyCenter).addScaledVector(stemDirection, controlBodyRadius + stemHeight)
    reusable.quaternion.setFromUnitVectors(reusable.zAxis, stemDirection)
    wheel.quaternion.copy(reusable.quaternion)
    assignComponentData(wheel, component, 'fitting')
    group.add(wheel)
  } else {
    const axis = getPairedComponentAxis(segmentPairs, bodyCenter)
    const bodyLength = Math.max(bodyRadius * 1.55, radius * 2.1)
    addComponentMesh(group, new THREE.CylinderGeometry(bodyRadius * 0.82, bodyRadius * 0.82, bodyLength, 24), material, component, 'fitting', bodyCenter, axis)
    addComponentMesh(group, new THREE.BoxGeometry(bodyRadius * 1.15, bodyRadius * 1.15, bodyRadius * 1.15), material, component, 'fitting', bodyCenter, axis)
  }
  return group
}

function addFilterComponentGeometry(group, segmentPairs, radius, bodyRadius, lineRadius, material, component) {
  const sharedPoint = getSharedSegmentPoint(segmentPairs)
  const angleInfo = sharedPoint ? getSegmentAngleInfo(segmentPairs, sharedPoint) : null
  const isRightAngle = angleInfo && Math.abs(angleInfo.dot) < 0.25
  const isStraight = !angleInfo || Math.abs(angleInfo.dot) > 0.94

  if (isRightAngle) {
    segmentPairs.forEach((segment) => {
      addCylinderBetweenPoints(group, segment.start, segment.end, lineRadius, material, component, 'fitting', 24)
    })
    addComponentMesh(group, new THREE.SphereGeometry(lineRadius, 28, 14), material, component, 'fitting', sharedPoint)
    return
  }

  const throughEnds = isStraight && sharedPoint
    ? getNonSharedSegmentEnds(segmentPairs, sharedPoint)
    : null
  if (throughEnds?.length === 2) {
    addCylinderBetweenPoints(group, throughEnds[0], throughEnds[1], lineRadius, material, component, 'fitting', 28)
    const axis = getDominantAxis(throughEnds[0], throughEnds[1])
    const center = new THREE.Vector3().copy(throughEnds[0]).add(throughEnds[1]).multiplyScalar(0.5)
    const bodyLength = Math.max(bodyRadius * 2.35, radius * 2.8)
    addComponentMesh(group, new THREE.CylinderGeometry(bodyRadius * 0.82, bodyRadius * 0.82, bodyLength, 28), material, component, 'fitting', center, axis)
    const capOffset = bodyLength * 0.42
    addComponentMesh(group, new THREE.CylinderGeometry(bodyRadius * 0.95, bodyRadius * 0.95, radius * 0.28, 24), material, component, 'fitting', new THREE.Vector3().copy(center).addScaledVector(axis, capOffset), axis)
    addComponentMesh(group, new THREE.CylinderGeometry(bodyRadius * 0.95, bodyRadius * 0.95, radius * 0.28, 24), material, component, 'fitting', new THREE.Vector3().copy(center).addScaledVector(axis, -capOffset), axis)
    return
  }

  segmentPairs.forEach((segment) => {
    addCylinderBetweenPoints(group, segment.start, segment.end, lineRadius, material, component, 'fitting', 24)
  })
  const bodyCenter = sharedPoint || getSegmentPairsCenter(segmentPairs)
  const axis = getPairedComponentAxis(segmentPairs, bodyCenter)
  addComponentMesh(group, new THREE.CylinderGeometry(bodyRadius * 0.82, bodyRadius * 0.82, Math.max(bodyRadius * 2.0, radius * 2.4), 28), material, component, 'fitting', bodyCenter, axis)
}

function isCustomMultiLineType(type) {
  return ['teed-reducer', 'teed-elbow', 'angle-valve', 'three-way-valve', 'four-way-valve', 'instrument', 'misc-component', 'trap', 'filter'].includes(type)
}

function getMultiLineBodyRadius(type, radius) {
  if (type === 'filter') return radius * 1.7
  if (type === 'trap') return radius * 1.55
  if (type === 'instrument') return radius * 1.3
  if (type === 'teed-reducer' || type === 'teed-elbow') return radius * 1.45
  if (type === 'three-way-valve' || type === 'four-way-valve') return radius * 1.55
  return radius * 1.35
}

function getComponentSegmentPairs(component, toWorld) {
  const segments = component.segments?.length
    ? component.segments
    : [{ start: component.start, end: component.end }]
  return segments
    .filter((segment) => segment.start && segment.end)
    .map((segment) => ({ start: toWorld(segment.start), end: toWorld(segment.end) }))
    .filter((segment) => segment.start.distanceTo(segment.end) > 1e-6)
}

function expandAngleValveSegmentPairs(component, segmentPairs, radius, toWorld, connectionRefsByPoint) {
  if (component.type !== 'angle-valve' || segmentPairs.length !== 1 || !component.segments?.length) {
    return
  }
  if (!component.start || !component.end || pointKey(component.start) === pointKey(component.end)) {
    return
  }
  const startPoint = toWorld(component.start)
  const endPoint = toWorld(component.end)
  const startDirection = getAngleValvePortDirection(component, component.start, toWorld, connectionRefsByPoint, true)
  const endDirection = getAngleValvePortDirection(component, component.end, toWorld, connectionRefsByPoint, false)
  if (!startDirection || !endDirection || Math.abs(startDirection.dot(endDirection)) > 0.94) {
    return
  }
  const corner = getClosestPointBetweenLines(startPoint, startDirection, endPoint, endDirection)
  if (!corner) {
    return
  }
  if (corner.distanceTo(startPoint) <= 1e-6 || corner.distanceTo(endPoint) <= 1e-6) {
    return
  }
  segmentPairs.splice(0, segmentPairs.length, {
    start: startPoint,
    end: corner.clone(),
  }, {
    start: corner.clone(),
    end: endPoint,
  })
}

function getAngleValvePortDirection(component, point, toWorld, connectionRefsByPoint, awayFromConnection) {
  const worldPoint = toWorld(point)
  const refs = connectionRefsByPoint.get(pointKey(point)) || []
  for (const ref of refs) {
    const otherComponent = ref.component
    if (!otherComponent || otherComponent.id === component.id || !otherComponent.start || !otherComponent.end) {
      continue
    }
    const otherPoint = pointKey(otherComponent.start) === pointKey(point)
      ? otherComponent.end
      : pointKey(otherComponent.end) === pointKey(point)
        ? otherComponent.start
        : null
    if (!otherPoint) {
      continue
    }
    const otherWorld = toWorld(otherPoint)
    const direction = awayFromConnection
      ? new THREE.Vector3().subVectors(worldPoint, otherWorld)
      : new THREE.Vector3().subVectors(otherWorld, worldPoint)
    if (direction.length() > 1e-6) {
      return direction.normalize()
    }
  }
  return null
}

function getClosestPointBetweenLines(pointA, directionA, pointB, directionB) {
  const between = new THREE.Vector3().subVectors(pointA, pointB)
  const a = directionA.dot(directionA)
  const b = directionA.dot(directionB)
  const c = directionB.dot(directionB)
  const d = directionA.dot(between)
  const e = directionB.dot(between)
  const denominator = a * c - b * b
  if (Math.abs(denominator) <= 1e-9) {
    return null
  }
  const t = (b * e - c * d) / denominator
  const u = (a * e - b * d) / denominator
  const closestA = pointA.clone().addScaledVector(directionA, t)
  const closestB = pointB.clone().addScaledVector(directionB, u)
  return closestA.add(closestB).multiplyScalar(0.5)
}

function getSharedSegmentPoint(segmentPairs) {
  const points = []
  segmentPairs.forEach((segment) => points.push(segment.start, segment.end))
  for (const point of points) {
    const count = points.filter((candidate) => candidate.distanceTo(point) <= 1e-6).length
    if (count > 1) {
      return point.clone()
    }
  }
  return null
}

function getPairedComponentEndpointClearance(segmentPairs, center) {
  const distances = []
  segmentPairs.forEach((segment) => {
    ;[segment.start, segment.end].forEach((point) => {
      const distance = point.distanceTo(center)
      if (distance > 1e-6) {
        distances.push(distance)
      }
    })
  })
  return distances.length ? Math.min(...distances) : 0
}

function getInstrumentBodyDimensions(segmentPairs, bodyCenter, bodyRadius, lineRadius) {
  const clearance = getPairedComponentEndpointClearance(segmentPairs, bodyCenter)
  const crossRadius = Math.max(bodyRadius, lineRadius * 1.35)
  const crossSize = Math.max(crossRadius * 1.65, lineRadius * 2.35)
  const naturalAxialSize = crossRadius * 1.35
  const axialLimit = clearance > 1e-6 ? clearance * 0.82 : naturalAxialSize
  const axialSize = Math.max(Math.min(naturalAxialSize, axialLimit), Math.min(lineRadius * 0.45, axialLimit))
  return {
    crossRadius,
    crossSize,
    axialSize,
  }
}

function getSegmentAngleInfo(segmentPairs, sharedPoint) {
  const directions = segmentPairs
    .map((segment) => {
      if (segment.start.distanceTo(sharedPoint) <= 1e-6) {
        return new THREE.Vector3().subVectors(segment.end, sharedPoint)
      }
      if (segment.end.distanceTo(sharedPoint) <= 1e-6) {
        return new THREE.Vector3().subVectors(segment.start, sharedPoint)
      }
      return null
    })
    .filter((direction) => direction && direction.length() > 1e-6)
    .map((direction) => direction.normalize())
  if (directions.length < 2) {
    return null
  }
  return { dot: directions[0].dot(directions[1]), directions }
}

function getNonSharedSegmentEnds(segmentPairs, sharedPoint) {
  return segmentPairs
    .map((segment) => {
      if (segment.start.distanceTo(sharedPoint) <= 1e-6) return segment.end
      if (segment.end.distanceTo(sharedPoint) <= 1e-6) return segment.start
      return null
    })
    .filter(Boolean)
}

function getSegmentPairsCenter(segmentPairs) {
  const center = new THREE.Vector3()
  let count = 0
  segmentPairs.forEach((segment) => {
    center.add(segment.start).add(segment.end)
    count += 2
  })
  return count ? center.multiplyScalar(1 / count) : new THREE.Vector3()
}

function addCylinderBetweenPoints(group, start, end, radius, material, component, kind, radialSegments = 18) {
  const length = start.distanceTo(end)
  if (length <= 1e-6) {
    return null
  }
  const center = new THREE.Vector3().copy(start).add(end).multiplyScalar(0.5)
  const direction = new THREE.Vector3().subVectors(end, start).normalize()
  return addComponentMesh(group, new THREE.CylinderGeometry(radius, radius, length, radialSegments), material, component, kind, center, direction)
}

function getDominantAxis(start, end) {
  const direction = new THREE.Vector3().subVectors(end, start)
  if (direction.length() <= 1e-6) {
    return reusable.yAxis.clone()
  }
  return direction.normalize()
}

function getPairedComponentBodyDirection(segmentPairs, bodyCenter) {
  const connected = []
  segmentPairs.forEach((segment) => {
    if (segment.start.distanceTo(bodyCenter) <= 1e-6) connected.push(segment.end)
    if (segment.end.distanceTo(bodyCenter) <= 1e-6) connected.push(segment.start)
  })
  if (connected.length >= 2) {
    const first = new THREE.Vector3().subVectors(connected[0], bodyCenter).normalize()
    const second = new THREE.Vector3().subVectors(connected[1], bodyCenter).normalize()
    const bisector = first.add(second)
    if (bisector.length() > 1e-6) {
      return bisector.normalize()
    }
  }
  return getStemDirection(getDominantAxis(segmentPairs[0].start, segmentPairs.at(-1).end))
}

function getPairedComponentAxis(segmentPairs, bodyCenter) {
  const longest = segmentPairs.reduce((best, segment) => {
    const length = segment.start.distanceTo(segment.end)
    return length > best.length ? { segment, length } : best
  }, { segment: segmentPairs[0], length: 0 }).segment
  const connected = segmentPairs
    .map((segment) => {
      if (segment.start.distanceTo(bodyCenter) <= 1e-6) return segment.end
      if (segment.end.distanceTo(bodyCenter) <= 1e-6) return segment.start
      return null
    })
    .filter(Boolean)
  if (connected.length >= 2) {
    const axis = new THREE.Vector3().subVectors(connected[0], connected[1])
    if (axis.length() > 1e-6) {
      return axis.normalize()
    }
  }
  return getDominantAxis(longest.start, longest.end)
}

function addComponentMesh(group, geometry, material, component, kind, position, direction = reusable.yAxis) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.copy(position)
  if (direction) {
    reusable.quaternion.setFromUnitVectors(reusable.yAxis, direction.clone().normalize())
    mesh.quaternion.copy(reusable.quaternion)
  }
  assignComponentData(mesh, component, kind)
  group.add(mesh)
  return mesh
}

function assignComponentData(mesh, component, kind) {
  mesh.userData.kind = kind
  mesh.userData.componentId = component.id
  mesh.userData.component = component
}

function getStemDirection(axis) {
  const up = new THREE.Vector3(0, 1, 0)
  if (Math.abs(axis.dot(up)) < 0.84) {
    return up
  }
  return new THREE.Vector3(1, 0, 0)
}

function getReducerAxis(start, end) {
  const delta = new THREE.Vector3().subVectors(end, start)
  if (delta.length() <= 1e-6) {
    return null
  }
  const abs = [Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z)]
  const axis = new THREE.Vector3()
  if (abs[0] >= abs[1] && abs[0] >= abs[2]) {
    axis.set(Math.sign(delta.x) || 1, 0, 0)
  } else if (abs[1] >= abs[0] && abs[1] >= abs[2]) {
    axis.set(0, Math.sign(delta.y) || 1, 0)
  } else {
    axis.set(0, 0, Math.sign(delta.z) || 1)
  }
  return axis
}

function createFrustumBetweenPoints(start, end, startRadius, endRadius, axis, radialSegments = 24) {
  const helper = Math.abs(axis.dot(reusable.yAxis)) > 0.92 ? reusable.zAxis : reusable.yAxis
  const right = new THREE.Vector3().crossVectors(helper, axis).normalize()
  const up = new THREE.Vector3().crossVectors(axis, right).normalize()
  const positions = []
  const indices = []

  for (let ring = 0; ring < 2; ring += 1) {
    const center = ring === 0 ? start : end
    const radius = ring === 0 ? startRadius : endRadius
    for (let index = 0; index < radialSegments; index += 1) {
      const angle = (Math.PI * 2 * index) / radialSegments
      const radial = new THREE.Vector3()
        .copy(right)
        .multiplyScalar(Math.cos(angle))
        .addScaledVector(up, Math.sin(angle))
        .normalize()
      const point = new THREE.Vector3().copy(center).addScaledVector(radial, radius)
      positions.push(point.x, point.y, point.z)
    }
  }
  const startCenterIndex = positions.length / 3
  positions.push(start.x, start.y, start.z)
  const endCenterIndex = positions.length / 3
  positions.push(end.x, end.y, end.z)

  for (let index = 0; index < radialSegments; index += 1) {
    const next = (index + 1) % radialSegments
    indices.push(index, radialSegments + index, radialSegments + next)
    indices.push(index, radialSegments + next, next)
    indices.push(startCenterIndex, next, index)
    indices.push(endCenterIndex, radialSegments + index, radialSegments + next)
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function createWeldInstancedSymbols(components, defaultRadius, getRadius, toWorld, toWorldDirection) {
  const welds = components.filter((component) => component.type === 'weld' && component.start && !component.oletWeld)
  if (!welds.length) {
    return null
  }

  const group = new THREE.Group()
  group.name = 'weld-symbols-instanced'
  const weldGroups = new Map()
  welds.forEach((component) => {
    const key = getWeldPointColorKey(component)
    if (!weldGroups.has(key)) {
      weldGroups.set(key, [])
    }
    weldGroups.get(key).push(component)
  })
  weldGroups.forEach((groupWelds, key) => {
    const mesh = createWeldInstancedSymbolMesh(groupWelds, key, defaultRadius, getRadius, toWorld, toWorldDirection)
    if (mesh) {
      group.add(mesh)
    }
  })
  return group.children.length ? group : null
}

function createWeldInstancedSymbolMesh(welds, colorKey, defaultRadius, getRadius, toWorld, toWorldDirection) {
  const geometry = new THREE.TorusGeometry(1, 0.09, 10, 32)
  geometry.computeBoundingBox()
  const material = createWeldMaterial(colorKey)
  const mesh = new THREE.InstancedMesh(geometry, material, welds.length)
  mesh.name = `weld-symbols-${colorKey}`
  mesh.userData.kind = 'instanced-symbol'
  mesh.userData.instanceComponentIds = []
  mesh.userData.componentsByInstance = []
  mesh.userData.instanceRadii = []

  welds.forEach((component, index) => {
    const position = toWorld(component.displayStart || component.start)
    const componentRadius = getRadius(component.spec)
    const radius = Math.max(componentRadius || 0, defaultRadius * 0.12)
    const direction = component.direction
      ? toWorldDirection(component.direction)
      : reusable.zAxis
    reusable.quaternion.setFromUnitVectors(reusable.zAxis, direction)
    reusable.matrix.compose(
      position,
      reusable.quaternion,
      new THREE.Vector3(radius, radius, radius),
    )
    mesh.setMatrixAt(index, reusable.matrix)
    mesh.userData.instanceComponentIds[index] = component.id
    mesh.userData.componentsByInstance[index] = component
    mesh.userData.instanceRadii[index] = radius
  })

  mesh.instanceMatrix.needsUpdate = true
  return mesh
}

function createOletWeldSymbols(components, defaultRadius, toWorld, toWorldDirection) {
  const welds = components.filter((component) => component.type === 'weld' && component.oletWeld)
  if (!welds.length) {
    return null
  }
  const group = new THREE.Group()
  group.name = 'olet-weld-symbols'
  const material = getMaterial('weld')
  welds.forEach((component) => {
    const weldMaterial = material.clone()
    weldMaterial.color.copy(getWeldPointColor(component))
    const mesh = createOletWeldMesh(component, defaultRadius, toWorld, toWorldDirection, weldMaterial)
    if (mesh) {
      group.add(mesh)
    }
  })
  return group
}

function getWeldPointColor(component) {
  return new THREE.Color(getWeldPointColorValue(getWeldPointColorKey(component)))
}

function getWeldPointColorKey(component) {
  const pointType = String(component?.weldPointType || '').toUpperCase()
  return WELD_POINT_TYPE_COLORS[pointType] ? pointType : 'DEFAULT'
}

function getWeldPointColorValue(colorKey) {
  return WELD_POINT_TYPE_COLORS[colorKey] || TYPE_COLORS.weld
}

function createWeldMaterial(colorKey) {
  return new THREE.MeshStandardMaterial({
    color: getWeldPointColorValue(colorKey),
    roughness: 0.36,
    metalness: 0.12,
  })
}

function createOletWeldMesh(component, defaultRadius, toWorld, toWorldDirection, material) {
  const data = component.oletWeld
  if (!data?.center || !data?.hostAxis || !data?.branchAxis || !(data.hostRadius > 0) || !(data.branchRadius > 0)) {
    return null
  }
  const center = toWorld(data.center)
  const hostAxis = toWorldDirection(data.hostAxis)
  const branchAxis = toWorldDirection(data.branchAxis)
  const hostRadius = toWorldLength(data.hostRadius, toWorld)
  const branchRadius = toWorldLength(data.branchRadius, toWorld)
  const rawCurveRadius = Math.max(toWorldLength(data.curveRadius || data.branchRadius, toWorld), branchRadius)
  const curveRadius = Math.max(branchRadius, Math.min(rawCurveRadius, branchRadius * 1.8, hostRadius * 0.35))
  if (hostRadius <= 1e-6 || branchRadius <= 1e-6 || curveRadius <= 1e-6) {
    return null
  }
  const sideAxis = new THREE.Vector3().crossVectors(hostAxis, branchAxis)
  if (sideAxis.length() <= 1e-6) {
    return null
  }
  sideAxis.normalize()
  const hostTangent = new THREE.Vector3().crossVectors(branchAxis, sideAxis).normalize()
  const points = []
  const samples = 80
  for (let index = 0; index <= samples; index += 1) {
    const angle = Math.PI * 2 * index / samples
    const alongHost = branchRadius * Math.cos(angle)
    const sideOffset = branchRadius * Math.sin(angle)
    const curveSideOffset = curveRadius * Math.sin(angle)
    const towardBranch = Math.sqrt(Math.max(hostRadius * hostRadius - curveSideOffset * curveSideOffset, 0))
    const radial = new THREE.Vector3()
      .addScaledVector(branchAxis, towardBranch)
      .addScaledVector(sideAxis, sideOffset)
    points.push(new THREE.Vector3()
      .copy(center)
      .addScaledVector(hostTangent, alongHost)
      .add(radial))
  }
  const curve = new THREE.CatmullRomCurve3(points, true, 'centripetal')
  const tubeRadius = Math.max(defaultRadius * 0.015, Math.min(branchRadius * 0.16, defaultRadius * 0.012 + branchRadius * 0.075))
  const geometry = new THREE.TubeGeometry(curve, 96, tubeRadius, 8, true)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = `olet-weld-${component.id}`
  mesh.userData.kind = 'symbol'
  mesh.userData.componentId = component.id
  mesh.userData.component = component
  return mesh
}

function toWorldLength(value, toWorld) {
  const origin = toWorld([0, 0, 0])
  const target = toWorld([value, 0, 0])
  return origin.distanceTo(target)
}

function createComponentSymbol(component, defaultRadius, componentRadius, toWorld) {
  const type = component.type || 'component'
  const position = toWorld(component.displayStart || component.start)
  const radius = type === 'weld'
    ? Math.max(componentRadius || 0, defaultRadius * 0.12)
    : Math.max(componentRadius || defaultRadius, defaultRadius * 0.7)
  if (type === 'flow-arrow') {
    return createFlowArrowSymbol(component, radius, position)
  }
  if (type === 'instrument' && !component.end && !component.segments?.length) {
    return createInstrumentBubbleSymbol(component, radius, position)
  }
  let geometry
  if (type === 'weld') {
    const tubeRadius = Math.max(defaultRadius * 0.015, Math.min(radius * 0.14, defaultRadius * 0.012 + radius * 0.075))
    geometry = new THREE.TorusGeometry(radius, tubeRadius, 10, 32)
  } else if (type === 'gasket') {
    geometry = new THREE.CylinderGeometry(radius * 1.28, radius * 1.28, Math.max(radius * 0.28, defaultRadius * 0.32), 28)
  } else if (type === 'flange') {
    geometry = new THREE.CylinderGeometry(radius * 1.42, radius * 1.42, Math.max(radius * 0.55, defaultRadius * 0.6), 28)
  } else if (type === 'valve') {
    geometry = new THREE.BoxGeometry(radius * 2.9, radius * 1.95, radius * 1.95)
  } else if (type === 'instrument') {
    geometry = new THREE.CylinderGeometry(radius * 0.95, radius * 0.95, Math.max(radius * 0.28, defaultRadius * 0.32), 28)
  } else if (type === 'misc-component') {
    geometry = new THREE.BoxGeometry(radius * 1.8, radius * 1.1, radius * 1.1)
  } else if (type === 'filter') {
    geometry = new THREE.CylinderGeometry(radius * 1.15, radius * 1.15, Math.max(radius * 1.8, defaultRadius * 1.8), 24)
  } else if (type === 'trap') {
    geometry = new THREE.CylinderGeometry(radius * 0.95, radius * 1.2, Math.max(radius * 1.7, defaultRadius * 1.7), 20)
  } else if (type === 'equipment') {
    geometry = new THREE.SphereGeometry(radius * 1.45, 18, 12)
  } else if (type === 'branch') {
    geometry = new THREE.OctahedronGeometry(radius * 1.35)
  } else {
    geometry = new THREE.SphereGeometry(radius * 1.1, 16, 10)
  }
  const mesh = new THREE.Mesh(geometry, getMaterial(type))
  mesh.name = `${type}-symbol-${component.lineNumber}`
  mesh.position.copy(position)
  mesh.userData.kind = 'symbol'
  mesh.userData.componentId = component.id
  mesh.userData.component = component
  return mesh
}

function createFlowArrowSymbol(component, radius, position) {
  const group = new THREE.Group()
  group.name = `flow-arrow-symbol-${component.lineNumber}`
  group.position.copy(position)
  group.userData.kind = 'symbol'
  group.userData.componentId = component.id
  group.userData.component = component
  const material = getMaterial('flow-arrow', { depthTest: false, depthWrite: false })
  const shaftLength = radius * 2.35
  const headLength = radius * 1.0
  const shaftCenter = new THREE.Vector3(0, shaftLength * 0.35, 0)
  const headCenter = new THREE.Vector3(0, shaftLength * 0.82, 0)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.12, radius * 0.12, shaftLength, 12), material)
  shaft.position.copy(shaftCenter)
  shaft.renderOrder = 10
  assignComponentData(shaft, component, 'symbol')
  group.add(shaft)
  const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.38, headLength, 18), material)
  head.position.copy(headCenter)
  head.renderOrder = 10
  assignComponentData(head, component, 'symbol')
  group.add(head)
  group.renderOrder = 10
  return group
}

function createInstrumentBubbleSymbol(component, radius, position) {
  const group = new THREE.Group()
  group.name = `instrument-bubble-symbol-${component.lineNumber}`
  group.position.copy(position)
  group.userData.kind = 'symbol'
  group.userData.componentId = component.id
  group.userData.component = component
  const material = getMaterial('instrument')
  const stemLength = radius * 1.45
  const diskRadius = radius * 1.12
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, stemLength, 14), material)
  stem.position.set(0, stemLength * 0.5, 0)
  assignComponentData(stem, component, 'symbol')
  group.add(stem)
  const disk = new THREE.Mesh(new THREE.CylinderGeometry(diskRadius, diskRadius, radius * 0.16, 36), material)
  disk.rotation.x = Math.PI / 2
  disk.position.set(0, stemLength + diskRadius, 0)
  assignComponentData(disk, component, 'symbol')
  group.add(disk)
  if (component.instrumentTag) {
    const label = createTextSprite(component.instrumentTag, diskRadius * 1.7, diskRadius * 0.52)
    label.position.set(0, stemLength + diskRadius, radius * 0.12)
    assignComponentData(label, component, 'symbol')
    group.add(label)
  }
  return group
}

function createTextSprite(text, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 160
  const context = canvas.getContext('2d')
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = 'rgba(255,255,255,0.92)'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#0f172a'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const value = String(text).trim()
  const fontSize = value.length > 10 ? 42 : 54
  context.font = `700 ${fontSize}px "Microsoft YaHei", "Segoe UI", Arial, sans-serif`
  context.fillText(value, canvas.width / 2, canvas.height / 2, canvas.width - 24)
  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
  return mesh
}

export function getTypeColor(type) {
  return TYPE_COLORS[type] || TYPE_COLORS.component
}
