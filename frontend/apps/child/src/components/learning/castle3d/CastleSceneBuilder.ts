/**
 * CastleSceneBuilder — procedural low-poly subject town.
 *
 * Each subject owns a plot. Its building grows from a thatched hut to a grand
 * castle as mastery rises. Paths, trees, flowers and animals make the scene
 * read as a living town rather than a row of progress walls.
 */
import {
  Group,
  MeshStandardMaterial,
  Mesh,
  BoxGeometry,
  ConeGeometry,
  SphereGeometry,
  CylinderGeometry,
  Vector3,
  Box3,
  type Material,
  type BufferGeometry,
  type Object3D,
} from 'three'
import type {
  CastleIndex,
  CastleTower,
  CastleFloor,
  CastleWindow,
} from '@/api/learning'

const PLOT_SPACING = 6.6
const PLOT_RADIUS = 2.6
const PLOT_COLUMNS = 5
const MAX_BRICKS_PER_FLOOR = 8
const FACADE_Z = 1.38
const BRICK_SIZE = { x: 0.22, y: 0.16, z: 0.18 }

/** Visual tiers — 0 hut, 1 cottage, 2 tower, 3 grand castle. */
export type CastleStage = 0 | 1 | 2 | 3

export interface CastleScene {
  root: Group
  towers: Map<string, Group>
  windows: Mesh[]
  windowSubjects: Map<Mesh, string>
}

function material(color: string, roughness = 0.82): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness })
}

function addMesh(
  parent: Group,
  geometry: BufferGeometry,
  color: string,
  type: string,
  x = 0,
  y = 0,
  z = 0,
  subject?: string,
): Mesh {
  const mesh = new Mesh(geometry, material(color))
  mesh.position.set(x, y, z)
  mesh.userData = subject ? { subject, type } : { type }
  parent.add(mesh)
  return mesh
}

function darkenColor(color: string, factor: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (!hex) return '#4a4a4a'
  const value = parseInt(hex[1], 16)
  const r = Math.round(((value >> 16) & 0xff) * factor)
  const g = Math.round(((value >> 8) & 0xff) * factor)
  const b = Math.round((value & 0xff) * factor)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

export function masteryRatio(tower: CastleTower): number {
  if (tower.total_count <= 0) return 0
  return Math.max(0, Math.min(1, tower.mastered_count / tower.total_count))
}

export function buildingStage(tower: CastleTower): CastleStage {
  const ratio = masteryRatio(tower)
  if (ratio >= 0.75) return 3
  if (ratio >= 0.5) return 2
  if (ratio >= 0.25) return 1
  return 0
}

/** Build full procedural town scene from API data. */
export function buildCastleScene(castle: CastleIndex): CastleScene {
  const root = new Group()
  const towers = new Map<string, Group>()
  const windows: Mesh[] = []
  const windowSubjects = new Map<Mesh, string>()

  const rows = Math.ceil(castle.towers.length / PLOT_COLUMNS)
  const cols = Math.min(PLOT_COLUMNS, Math.max(1, castle.towers.length))
  const startX = -((cols - 1) * PLOT_SPACING) / 2
  const startZ = -((rows - 1) * PLOT_SPACING) / 2
  const outermostPlot = Math.hypot(Math.abs(startX), Math.abs(startZ)) + PLOT_RADIUS

  buildTownGround(root, castle.towers.length, outermostPlot)
  const town = new Group()
  town.userData.type = 'town'
  root.add(town)

  castle.towers.forEach((tower, index) => {
    const row = Math.floor(index / PLOT_COLUMNS)
    const col = index % PLOT_COLUMNS
    const x = startX + col * PLOT_SPACING
    const z = startZ + row * PLOT_SPACING
    const group = buildTower(tower, x, z)
    town.add(group)
    towers.set(tower.subject, group)

    buildPlotDecor(group, tower.subject, row * cols + col, castle.streak_days)

    const towerWindows = castle.windows.filter((w) => w.subject === tower.subject)
    const windowMeshes = buildWindows(towerWindows, group, buildingStage(tower))
    windowMeshes.forEach((mesh) => {
      windows.push(mesh)
      windowSubjects.set(mesh, tower.subject)
    })

  })

  buildPaths(town, towers)

  return { root, towers, windows, windowSubjects }
}

function buildTownGround(root: Group, towerCount: number, outermostPlot: number): void {
  const radius = Math.max(8, outermostPlot + 2)
  const innerRadius = radius - 0.6
  addMesh(root, new CylinderGeometry(radius, radius, 0.5, 48), '#7fc7d8', 'water', 0, -0.55, 0)
  addMesh(root, new CylinderGeometry(innerRadius, innerRadius, 0.5, 48), '#a8d68b', 'ground', 0, -0.22, 0)
  addMesh(root, new CylinderGeometry(2.4, 2.4, 0.12, 24), '#e7d7ae', 'plaza', 0, 0.02, 0)

  // A few low hills beyond the town keep the horizon from feeling empty.
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + 0.4
    const distance = radius - 1
    addMesh(
      root,
      new SphereGeometry(2.4, 12, 8),
      '#8fc978',
      'hill',
      Math.cos(angle) * distance,
      -0.4,
      Math.sin(angle) * distance,
    )
  }
}

function buildPaths(town: Group, towers: Map<string, Group>): void {
  const paths = new Group()
  paths.userData.type = 'paths'
  towers.forEach((group) => {
    const dx = group.position.x
    const dz = group.position.z
    const segments = 3
    for (let i = 0; i < segments; i++) {
      const t0 = (i + 0.5) / segments
      const x = dx * t0
      const z = dz * t0
      const stone = addMesh(
        paths,
        new BoxGeometry(0.6, 0.06, 0.6),
        '#e8d8b5',
        'path',
        x,
        0.02,
        z,
      )
      stone.rotation.y = Math.atan2(dx, dz)
    }
  })
  town.add(paths)
}

/** A single subject plot: either a hut, cottage, tower or grand castle. */
export function buildTower(tower: CastleTower, xOffset: number, zOffset = 0): Group {
  const group = new Group()
  const stage = buildingStage(tower)
  const theme = '#d9b382'
  group.userData.subject = tower.subject
  group.userData.stage = stage
  group.position.set(xOffset, 0, zOffset)

  addMesh(group, new CylinderGeometry(2.5, 2.5, 0.16, 20), '#d9c79f', 'plot', 0, 0.08, 0)
  addMesh(group, new BoxGeometry(1.7, 0.18, 0.7), theme, 'plot-gate', 0, 0.2, 1.55, tower.subject)

  if (stage === 0) buildHut(group, theme, tower.subject)
  else if (stage === 1) buildCottage(group, theme, tower.subject)
  else if (stage === 2) buildWatchtower(group, theme, tower.subject)
  else buildGrandCastle(group, theme, tower.subject)

  tower.floors.forEach((floor, index) => {
    const floorGroup = buildFloor(floor, index, tower.subject, stage)
    group.add(floorGroup)
  })

  // Overhead taps land on roofs, trees and the plot itself — every visible
  // mesh in the subject's plot must resolve back to that subject.
  group.traverse((obj) => {
    if ((obj as Mesh).isMesh) {
      ;(obj.userData as { subject?: string }).subject = tower.subject
    }
  })

  return group
}

function buildHut(group: Group, theme: string, subject: string): void {
  addMesh(group, new BoxGeometry(2, 1.15, 1.8), '#e8c99d', 'building', 0, 0.68, 0, subject)
  const roof = addMesh(group, new ConeGeometry(1.65, 1.1, 4), '#b88955', 'roof', 0, 1.8, 0)
  roof.rotation.y = Math.PI / 4
  addMesh(group, new BoxGeometry(0.55, 0.7, 0.08), darkenColor(theme, 0.6), 'door', 0, 0.4, 0.92, subject)
}

function buildCottage(group: Group, theme: string, subject: string): void {
  addMesh(group, new BoxGeometry(2.3, 1.55, 2), '#f0d8ab', 'building', 0, 0.85, 0, subject)
  const roof = addMesh(group, new ConeGeometry(1.85, 1.35, 4), '#d99b61', 'roof', 0, 2.3, 0)
  roof.rotation.y = Math.PI / 4
  addMesh(group, new BoxGeometry(0.6, 0.85, 0.08), darkenColor(theme, 0.6), 'door', 0, 0.48, 1.04, subject)
  addMesh(group, new BoxGeometry(0.38, 0.45, 0.42), '#a85d45', 'chimney', 0.62, 2.45, -0.5)
}

function buildWatchtower(group: Group, theme: string, subject: string): void {
  addMesh(group, new BoxGeometry(2.1, 2.6, 2.1), '#e4c79b', 'building', 0, 1.38, 0, subject)
  addMesh(group, new BoxGeometry(2.6, 0.28, 2.6), darkenColor(theme, 0.82), 'tower-cap', 0, 2.82, 0)
  for (const [x, z] of [[-1.05, -1.05], [1.05, -1.05], [-1.05, 1.05], [1.05, 1.05]]) {
    addMesh(group, new BoxGeometry(0.36, 0.45, 0.36), theme, 'battlement', x, 3.15, z)
  }
  addMesh(group, new ConeGeometry(0.85, 1.25, 4), darkenColor(theme, 0.9), 'spire', 0, 3.7, 0)
  addMesh(group, new BoxGeometry(0.6, 0.9, 0.08), darkenColor(theme, 0.55), 'door', 0, 0.5, 1.08, subject)
  addFlag(group, theme, 3.1)
}

function buildGrandCastle(group: Group, theme: string, subject: string): void {
  const stone = '#b9a08a'
  addMesh(group, new BoxGeometry(3.3, 2.2, 2.3), stone, 'building', 0, 1.2, 0, subject)
  addMesh(group, new BoxGeometry(1.15, 3.1, 1.15), '#e8d0a8', 'keep', 0, 1.75, -0.25, subject)
  for (const x of [-1.65, 1.65]) {
    addMesh(group, new BoxGeometry(1.2, 3, 1.2), theme, 'turret', x, 1.6, 0.1, subject)
    addMesh(group, new ConeGeometry(0.92, 1.4, 8), '#c9854f', 'spire', x, 3.75, 0.1)
  }
  addMesh(group, new ConeGeometry(0.88, 1.35, 8), '#c9854f', 'spire', 0, 4.05, -0.25)
  addMesh(group, new BoxGeometry(0.7, 1.1, 0.08), darkenColor(theme, 0.5), 'door', 0, 0.6, 1.2, subject)
  for (const x of [-1.1, 1.1]) {
    addMesh(group, new BoxGeometry(0.28, 0.55, 0.1), '#ffe6a0', 'window-light', x, 1.45, 1.19)
  }
  addFlag(group, theme, 5.9)
}

function addFlag(group: Group, color: string, y: number): void {
  addMesh(group, new CylinderGeometry(0.04, 0.04, 0.9, 6), '#7a5a43', 'flagpole', 0, y, 0)
  addMesh(group, new BoxGeometry(0.62, 0.38, 0.06), color, 'flag', 0.32, y + 0.28, 0)
}

function buildPlotDecor(group: Group, subject: string, seed: number, streak: number): void {
  const decor = new Group()
  decor.userData.subject = subject

  for (const x of [-1.95, 1.95]) {
    addMesh(decor, new CylinderGeometry(0.09, 0.12, 0.55, 6), '#8b684a', 'tree-trunk', x, 0.4, 1.4)
    addMesh(decor, new SphereGeometry(0.52, 8, 6), '#5fae74', 'tree', x, 0.98, 1.4)
  }
  for (let i = 0; i < 5; i++) {
    const angle = seed * 0.7 + i * 1.257
    const radius = 2.05
    addMesh(
      decor,
      new SphereGeometry(0.12, 6, 5),
      i % 2 === 0 ? '#ff8fa3' : '#ffd166',
      'flower',
      Math.cos(angle) * radius,
      0.28,
      Math.sin(angle) * radius,
    )
  }

  // A rabbit near the path: body, head and ears.
  addMesh(decor, new SphereGeometry(0.22, 8, 6), '#fff6e8', 'animal', 1.35, 0.3, 2.05)
  addMesh(decor, new SphereGeometry(0.14, 8, 6), '#fff6e8', 'animal', 1.35, 0.48, 2.28)
  for (const x of [1.28, 1.42]) {
    addMesh(decor, new BoxGeometry(0.07, 0.25, 0.05), '#fff6e8', 'animal', x, 0.68, 2.3)
  }

  if (streak >= 3) {
    addMesh(decor, new SphereGeometry(0.14, 6, 5), '#ff6b6b', 'streak-lantern', -1.3, 1.6, 1.7)
  }
  group.add(decor)
}

export function buildFloor(
  floor: CastleFloor,
  index: number,
  subject?: string,
  stage: CastleStage = 0,
): Group {
  const group = new Group()
  const brickCount = Math.min(calcBrickCount(floor), MAX_BRICKS_PER_FLOOR)
  const spacing = 0.28
  const rowCount = stage >= 2 ? 2 : 1
  const perRow = Math.ceil(brickCount / rowCount)

  for (let i = 0; i < brickCount; i++) {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    const x = (col - (perRow - 1) / 2) * spacing
    const y = 0.55 + row * 0.3 + index * 0.02
    const brick = buildBrick(x, FACADE_Z, y)
    if (subject) brick.userData.subject = subject
    group.add(brick)
  }
  group.userData = { floorIndex: index, floor }
  return group
}

export function buildBrick(x: number, z: number, y = 0): Mesh {
  const mesh = new Mesh(
    new BoxGeometry(BRICK_SIZE.x, BRICK_SIZE.y, BRICK_SIZE.z),
    material('#f2c879', 0.7),
  )
  mesh.position.set(x, y, z)
  mesh.userData = { type: 'brick' }
  return mesh
}

export function buildWindows(
  windowList: CastleWindow[],
  subjectOrGroup: string | Group,
  stage: CastleStage,
): Mesh[] {
  const subject = typeof subjectOrGroup === 'string' ? subjectOrGroup : String(subjectOrGroup.userData.subject ?? '')
  const host = typeof subjectOrGroup === 'string' ? null : subjectOrGroup
  return windowList.map((win, index) => {
    const mesh = new Mesh(
      new SphereGeometry(0.17, 12, 12),
      new MeshStandardMaterial({ color: 0xffd700, emissive: 0xffd700, emissiveIntensity: 0.45 }),
    )
    const base = stage === 3 ? 1.6 : stage === 2 ? 1.2 : 0.8
    mesh.position.set(index % 2 === 0 ? -0.95 : 0.95, base + (index % 3) * 0.45, FACADE_Z + 0.1)
    mesh.userData = { subject, type: 'window', window: win }
    host?.add(mesh)
    return mesh
  })
}

export function calcBrickCount(floor: CastleFloor): number {
  if (floor.total_count === 0) return 0
  const ratio = (floor.mastered_count + floor.learning_count) / floor.total_count
  return ratio === 0 ? 0 : Math.max(1, Math.round(ratio * MAX_BRICKS_PER_FLOOR))
}

export function getTowerCenter(towerGroup: Group): Vector3 {
  return new Vector3(towerGroup.position.x, 0, towerGroup.position.z)
}

export function getCastleBounds(scene: CastleScene): { center: Vector3; size: Vector3 } {
  const box = new Box3().setFromObject(scene.root)
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())
  if (!Number.isFinite(size.x) || size.length() === 0) {
    return { center: new Vector3(0, 2, 0), size: new Vector3(16, 5, 16) }
  }
  return { center, size }
}

export function disposeScene(scene: CastleScene): void {
  const disposeMesh = (obj: Object3D): void => {
    if (!(obj instanceof Mesh)) return
    obj.geometry.dispose()
    if (Array.isArray(obj.material)) {
      obj.material.forEach((m: Material) => m.dispose())
    } else {
      obj.material.dispose()
    }
  }
  scene.root.traverse(disposeMesh)
  scene.windows.forEach(disposeMesh)
}
