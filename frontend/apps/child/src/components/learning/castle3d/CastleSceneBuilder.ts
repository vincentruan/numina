/**
 * CastleSceneBuilder — converts CastleIndex data into three.js scene objects.
 *
 * Visual mapping:
 * - Tower: square shell with a front door, battlements and a pennant banner
 * - Floor: progress bricks on the front facade
 * - Window: emissive box window on the front/side facade (raycast target)
 * - Gate: a low wall with a central doorway joining the tower grid
 */
import {
  Group,
  MeshStandardMaterial,
  Mesh,
  BoxGeometry,
  SphereGeometry,
  Vector3,
  Box3,
  type Material,
} from 'three'
import type {
  CastleIndex,
  CastleTower,
  CastleFloor,
  CastleWindow,
} from '@/api/learning'
import { resolveThemeColor } from '../scene3d/resolveThemeColor'

/** Max bricks per floor to avoid rendering too many objects. */
const MAX_BRICKS_PER_FLOOR = 8

/** Tower spacing in panorama view. */
const TOWER_SPACING = 4
const TOWER_ROW_SPACING = 5

/** Floor height in 3D units. */
const FLOOR_HEIGHT = 2

/** Tower half-width. */
const TOWER_HALF_WIDTH = 1.5

/** Facade depth offset — keeps bricks/windows clear of the shell surface. */
const FACADE_Z = TOWER_HALF_WIDTH + 0.08

/** Brick size. */
const BRICK_SIZE = { x: 0.3, y: 0.2, z: 0.3 }

/** 3D scene build result. */
export interface CastleScene {
  /** Root group containing all towers. */
  root: Group
  /** Tower groups indexed by subject. */
  towers: Map<string, Group>
  /** Window meshes (raycaster targets). */
  windows: Mesh[]
  /** Window-to-subject mapping. */
  windowSubjects: Map<Mesh, string>
}

/**
 * Build a mesh with a resolved theme color, registered with a type tag.
 */
function createThemedMesh(
  geometry: BoxGeometry,
  color: string,
  type: string,
  subject?: string,
): Mesh {
  const material = new MeshStandardMaterial({ color, roughness: 0.7 })
  const mesh = new Mesh(geometry, material)
  mesh.userData = subject ? { subject, type } : { type }
  return mesh
}

/**
 * Darken a resolved theme colour by a factor, preserving its hue.
 */
function darkenColor(color: string, factor: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (!hex) return '#4a4a4a'
  const value = parseInt(hex[1], 16)
  const r = Math.round(((value >> 16) & 0xff) * factor)
  const g = Math.round(((value >> 8) & 0xff) * factor)
  const b = Math.round((value & 0xff) * factor)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

/**
 * Build full 3D castle scene from API data.
 */
export function buildCastleScene(castle: CastleIndex): CastleScene {
  const root = new Group()
  const towers = new Map<string, Group>()
  const windows: Mesh[] = []
  const windowSubjects = new Map<Mesh, string>()

  // Keep the skyline compact on phones: a single row of 21 towers is ~83
  // world units wide and forces the framing camera past its far plane.
  const columns = Math.max(1, Math.ceil(Math.sqrt(castle.towers.length)))
  const totalWidth = (Math.min(columns, castle.towers.length) - 1) * TOWER_SPACING
  const startX = -totalWidth / 2

  castle.towers.forEach((tower, index) => {
    const row = Math.floor(index / columns)
    const column = index % columns
    const x = startX + column * TOWER_SPACING
    const z = (row - (Math.ceil(castle.towers.length / columns) - 1) / 2) * TOWER_ROW_SPACING
    const towerGroup = buildTower(tower, x)
    towerGroup.position.z = z
    root.add(towerGroup)
    towers.set(tower.subject, towerGroup)

    // Build windows for this tower
    const towerWindows = castle.windows.filter(
      (w) => w.subject === tower.subject,
    )
    const windowMeshes = buildWindows(
      towerWindows,
      towerGroup,
      tower.floors.length,
    )
    windows.push(...windowMeshes)
    windowMeshes.forEach((mesh) => {
      windowSubjects.set(mesh, tower.subject)
    })
  })

  // A low wall with a central gate joins the tower rows into one castle.
  // Only added with multiple towers so a single tower reads as a tower.
  // Nest it in the first tower group so root.children stays tower-only —
  // callers rely on that one-to-one mapping for framing and hit testing.
  if (castle.towers.length > 1) {
    const gate = buildCastleGate(towers)
    // Gate coordinates are root-local; the first tower can sit at any grid
    // position, so cancel both axes before parenting to it.
    const firstTower = towers.values().next().value as Group | undefined
    if (firstTower) {
      gate.position.set(-firstTower.position.x, 0, -firstTower.position.z)
      firstTower.add(gate)
    }
  }

  return { root, towers, windows, windowSubjects }
}

/**
 * Build the low curtain wall and central gate joining the tower rows.
 */
function buildCastleGate(towers: Map<string, Group>): Group {
  const gate = new Group()
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity

  towers.forEach((group) => {
    minX = Math.min(minX, group.position.x)
    maxX = Math.max(maxX, group.position.x)
    minZ = Math.min(minZ, group.position.z)
    maxZ = Math.max(maxZ, group.position.z)
  })

  const midX = (minX + maxX) / 2
  const wallColor = '#c9b79c'
  const gateColor = '#8a6b4f'
  const wallHeight = 0.9
  const wallThickness = 0.35

  // Front wall runs across the towers, split around the central gate.
  const gateWidth = 1.2
  const frontZ = minZ - TOWER_ROW_SPACING / 2
  const leftWidth = midX - gateWidth / 2 - minX
  const rightWidth = maxX - (midX + gateWidth / 2)

  if (leftWidth > 0) {
    const wall = createThemedMesh(
      new BoxGeometry(leftWidth, wallHeight, wallThickness),
      wallColor,
      'castle-gate',
    )
    wall.position.set(minX + leftWidth / 2, wallHeight / 2, frontZ)
    gate.add(wall)
  }
  if (rightWidth > 0) {
    const wall = createThemedMesh(
      new BoxGeometry(rightWidth, wallHeight, wallThickness),
      wallColor,
      'castle-gate',
    )
    wall.position.set(midX + gateWidth / 2 + rightWidth / 2, wallHeight / 2, frontZ)
    gate.add(wall)
  }

  // Gatehouse: two piers and a lintel leave a clear doorway in the middle.
  const pierWidth = 0.35
  for (const side of [-1, 1]) {
    const pier = createThemedMesh(
      new BoxGeometry(pierWidth, wallHeight * 1.5, wallThickness * 1.4),
      gateColor,
      'castle-gate',
    )
    pier.position.set(midX + side * (gateWidth / 2 - pierWidth / 2), wallHeight * 0.75, frontZ)
    gate.add(pier)
  }
  const lintel = createThemedMesh(
    new BoxGeometry(gateWidth, wallHeight * 0.4, wallThickness * 1.4),
    gateColor,
    'castle-gate',
  )
  lintel.position.set(midX, wallHeight * 1.3, frontZ)
  gate.add(lintel)

  // Short side walls close the footprint without boxing the towers in.
  if (maxZ > minZ) {
    for (const x of [minX, maxX]) {
      const sideWall = createThemedMesh(
        new BoxGeometry(wallThickness, wallHeight, maxZ - minZ),
        wallColor,
        'castle-gate',
      )
      sideWall.position.set(x, wallHeight / 2, (minZ + maxZ) / 2)
      gate.add(sideWall)
    }
  }

  return gate
}

/**
 * Build a single tower group.
 */
export function buildTower(tower: CastleTower, xOffset: number): Group {
  const group = new Group()
  group.userData.subject = tower.subject
  group.position.set(xOffset, 0, 0)

  const floorCount = tower.floors.length
  const height = floorCount * FLOOR_HEIGHT
  const color = resolveThemeColor(tower.subject)
  const side = TOWER_HALF_WIDTH * 2

  // Pickable tower shell — the facade body keeps the 'tower' tag for raycasts.
  const body = createThemedMesh(
    new BoxGeometry(side, height, side),
    color,
    'tower',
    tower.subject,
  )
  body.position.y = height / 2
  group.add(body)

  // A narrower inset panel reads as the tower face and carries the label.
  const shell = createThemedMesh(
    new BoxGeometry(side * 0.82, height * 0.92, 0.08),
    color,
    'tower-shell',
  )
  shell.position.set(0, height / 2, TOWER_HALF_WIDTH + 0.01)
  group.add(shell)

  // Battlement blocks around the top edge.
  const merlonSize = side / 5
  const merlonHeight = 0.45
  for (const edge of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const offset = (i - 1) * (side / 2.6)
      const alongX = createThemedMesh(
        new BoxGeometry(merlonSize, merlonHeight, merlonSize),
        color,
        'battlement',
      )
      alongX.position.set(offset, height + merlonHeight / 2, edge * (TOWER_HALF_WIDTH - merlonSize / 2))
      group.add(alongX)

      const alongZ = createThemedMesh(
        new BoxGeometry(merlonSize, merlonHeight, merlonSize),
        color,
        'battlement',
      )
      alongZ.position.set(edge * (TOWER_HALF_WIDTH - merlonSize / 2), height + merlonHeight / 2, offset)
      group.add(alongZ)
    }
  }

  // Front door at the tower base — a darkened variant of the resolved
  // theme colour so the doorway reads as part of the tower.
  const doorColor = darkenColor(color, 0.55)
  const door = createThemedMesh(
    new BoxGeometry(0.7, 0.9, 0.12),
    doorColor,
    'tower-door',
  )
  door.position.set(0, 0.45, FACADE_Z)
  group.add(door)

  // Pennant banner above the battlement line.
  const banner = createThemedMesh(
    new BoxGeometry(0.8, 0.45, 0.08),
    color,
    'banner',
  )
  banner.position.set(0, height + merlonHeight + 0.35, 0)
  group.add(banner)

  // Build floors
  tower.floors.forEach((floor, index) => {
    const floorGroup = buildFloor(floor, index, tower.subject)
    floorGroup.position.y = index * FLOOR_HEIGHT + FLOOR_HEIGHT / 2
    group.add(floorGroup)
  })

  // Facade details are built before floors; tag all meshes so every visible
  // picking surface resolves to this tower's subject.
  tagTowerMeshes(group, tower.subject)

  return group
}

/**
 * Tag every mesh in a tower subtree as pickable, so a ray that first hits a
 * facade detail still selects the tower.
 */
function tagTowerMeshes(group: Group, subject: string): void {
  group.traverse((obj) => {
    if ((obj as { type?: string }).type === 'Mesh') {
      ;(obj.userData as { subject?: string }).subject = subject
    }
  })
}

/**
 * Build a floor group with bricks on the front facade.
 */
export function buildFloor(floor: CastleFloor, index: number, subject?: string): Group {
  const group = new Group()

  const brickCount = Math.min(calcBrickCount(floor), MAX_BRICKS_PER_FLOOR)
  const bricksPerRow = Math.ceil(Math.sqrt(brickCount))
  const spacing = 0.42

  for (let i = 0; i < brickCount; i++) {
    const row = Math.floor(i / bricksPerRow)
    const col = i % bricksPerRow
    const x = (col - (bricksPerRow - 1) / 2) * spacing
    const y = (row - Math.floor((brickCount - 1) / bricksPerRow) / 2) * spacing

    const brick = buildBrick(x, FACADE_Z + 0.12, y)
    group.add(brick)
  }

  group.userData = { floorIndex: index, floor }
  if (subject) tagTowerMeshes(group, subject)
  return group
}

/**
 * Build a single brick mesh.
 */
export function buildBrick(x: number, z: number, y: number = 0): Mesh {
  const geometry = new BoxGeometry(BRICK_SIZE.x, BRICK_SIZE.y, BRICK_SIZE.z)
  const material = new MeshStandardMaterial({
    color: 0xd4a574,
    roughness: 0.8,
  }) // Warm brick color
  const mesh = new Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.userData = { type: 'brick' }
  return mesh
}

/**
 * Build window meshes on the front/side tower facade.
 */
export function buildWindows(
  windowList: CastleWindow[],
  towerGroup: Group,
  floorCount: number,
): Mesh[] {
  const meshes: Mesh[] = []
  const height = floorCount * FLOOR_HEIGHT

  windowList.forEach((win, index) => {
    const geometry = new SphereGeometry(0.2, 16, 16)
    const material = new MeshStandardMaterial({
      color: 0xffd700, // Gold
      emissive: 0xffd700,
      emissiveIntensity: 0.5,
    })
    const mesh = new Mesh(geometry, material)

    // Facade placement: even floors on the front, others on the side.
    const y = Math.max(
      0.25,
      Math.min(height - 0.25, height * 0.3 + (index % 3) * (height * 0.2)),
    )
    const onSide = index % 2 === 1
    const x = onSide ? TOWER_HALF_WIDTH + 0.12 : (index % 3 - 1) * 0.55
    const z = onSide ? ((index % 3) - 1) * 0.55 : FACADE_Z + 0.08
    mesh.position.set(x, y, z)
    mesh.userData = { type: 'window', window: win }
    towerGroup.add(mesh)
    meshes.push(mesh)
  })

  return meshes
}

/**
 * Calculate brick count for a floor (capped at MAX_BRICKS_PER_FLOOR).
 * Mirrors the 2D KnowledgeCastle logic.
 */
export function calcBrickCount(floor: CastleFloor): number {
  if (floor.total_count === 0) return 0
  const ratio =
    (floor.mastered_count + floor.learning_count) / floor.total_count
  return ratio === 0 ? 0 : Math.max(1, Math.round(ratio * MAX_BRICKS_PER_FLOOR))
}

/**
 * Get tower center position in 3D space.
 */
export function getTowerCenter(towerGroup: Group): Vector3 {
  return new Vector3(towerGroup.position.x, 0, towerGroup.position.z)
}

/**
 * Measure the whole castle's axis-aligned bounds.
 * Used to frame the camera so tall towers are never clipped and short castles
 * are never a speck.
 */
export function getCastleBounds(scene: CastleScene): {
  center: Vector3
  size: Vector3
} {
  const box = new Box3().setFromObject(scene.root)
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())

  // A castle with no geometry would produce an infinite box — fall back
  // to a sensible default so the camera still frames something.
  if (!Number.isFinite(size.x) || size.length() === 0) {
    return { center: new Vector3(0, 2, 0), size: new Vector3(10, 6, 10) }
  }

  return { center, size }
}

/**
 * Dispose all materials and geometries in a scene.
 */
export function disposeScene(scene: CastleScene): void {
  scene.root.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m: Material) => m.dispose())
      } else {
        obj.material.dispose()
      }
    }
  })
}
