/**
 * Four-level scene builder for My Knowledge Universe.
 *
 * A: one sphere per subject; B: floating domain islands; C: stage stations on
 * one island path. All state signals use shape + glyph + light metadata so the
 * overlay and shaders can distinguish the five learning states without color
 * alone.
 */
import {
  Box3,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  type Material,
} from 'three'
import { layoutIsland, layoutPlanet, layoutUniverse } from './universeLayout'
import type { UniverseModel, UniverseStatus } from './universeData'

export type UniverseSceneLevel = 'universe' | 'planet' | 'island'

export interface UniverseScene {
  root: Group
  pickTargets: Object3D[]
  dispose(): void
  getBounds(): Box3
}

const STATE_STYLE: Record<UniverseStatus, { shape: string; glyph: string; glow: string; saturation: number }> = {
  mastered: { shape: 'star', glyph: '✓', glow: '#f2cb63', saturation: 1 },
  learning: { shape: 'ring', glyph: '◐', glow: '#6fd6c8', saturation: 1 },
  available: { shape: 'orb', glyph: '•', glow: '#8bb8f0', saturation: 0.9 },
  review: { shape: 'pulse', glyph: '↻', glow: '#e5a85c', saturation: 1 },
  locked: { shape: 'lock', glyph: '⊘', glow: '#7b8299', saturation: 0.35 },
}

function stateMaterial(status: UniverseStatus): MeshStandardMaterial {
  const style = STATE_STYLE[status]
  return new MeshStandardMaterial({
    color: style.glow,
    emissive: style.glow,
    emissiveIntensity: status === 'locked' ? 0.05 : 0.5,
    roughness: 0.55,
    transparent: status === 'locked',
    opacity: status === 'locked' ? 0.48 : 1,
  })
}

function addStateMarker(parent: Group, status: UniverseStatus, radius: number): Mesh {
  const style = STATE_STYLE[status]
  let geometry: SphereGeometry | RingGeometry | ConeGeometry | TorusGeometry | IcosahedronGeometry
  if (style.shape === 'ring') geometry = new TorusGeometry(radius, radius * 0.07, 6, 20)
  else if (style.shape === 'star') geometry = new IcosahedronGeometry(radius * 0.45, 0)
  else if (style.shape === 'lock') geometry = new ConeGeometry(radius * 0.35, radius * 0.7, 4)
  else if (style.shape === 'pulse') geometry = new TorusGeometry(radius * 0.6, radius * 0.11, 6, 24)
  else geometry = new SphereGeometry(radius * 0.3, 10, 8)
  const marker = new Mesh(geometry, stateMaterial(status))
  marker.position.set(0, radius * 1.3, 0)
  marker.userData = { type: 'stateMarker', visualState: status, shape: style.shape, glyph: style.glyph }
  parent.add(marker)
  return marker
}

function addStarfield(root: Group): void {
  const material = new MeshBasicMaterial({ color: '#cfd8ff', transparent: true, opacity: 0.65, fog: false })
  const geometry = new SphereGeometry(0.035, 6, 4)
  const instances = new InstancedMesh(geometry, material, 80)
  const transform = new Object3D()
  for (let i = 0; i < 80; i += 1) {
    const angle = (i * 2.39996) % (Math.PI * 2)
    const radius = 18 + (i % 11)
    transform.position.set(Math.cos(angle) * radius, ((i % 13) - 6) * 2.4, Math.sin(angle) * radius)
    transform.updateMatrix()
    instances.setMatrixAt(i, transform.matrix)
  }
  instances.instanceMatrix.needsUpdate = true
  instances.userData.type = 'star'
  root.add(instances)
}

function buildPlanet(subject: UniverseModel['subjects'][number]): Group {
  const group = new Group()
  const positions = layoutUniverse([subject])[0]
  group.position.set(positions.x, positions.y, positions.z)
  const style = STATE_STYLE[subject.families[0]?.status ?? 'available']
  const sphere = new Mesh(
    new SphereGeometry(2.2, 28, 20),
    new MeshStandardMaterial({ color: style.glow, roughness: 0.78, flatShading: false }),
  )
  sphere.userData = {
    type: 'planet', subject: subject.subject, landmark: subject.landmark,
    visualState: subject.families[0]?.status ?? 'available', shape: style.shape,
    glyph: style.glyph, glowColor: style.glow,
  }
  group.add(sphere)
  const ring = new Mesh(
    new TorusGeometry(2.7, 0.055, 6, 48),
    new MeshBasicMaterial({ color: '#f4e6bb', transparent: true, opacity: 0.45, side: DoubleSide }),
  )
  ring.rotation.x = Math.PI / 2.4
  group.add(ring)
  group.add(addStateMarker(group, subject.families[0]?.status ?? 'available', 2.2))
  return group
}

function buildIsland(family: UniverseModel['subjects'][number]['families'][number], subject: string): Group {
  const group = new Group()
  const positions = layoutPlanet(subject, [{ id: family.id, domain: family.domain, topicCount: family.stages.length }])[0]
  group.position.set(positions.x, positions.y + 1.8, positions.z)
  const style = STATE_STYLE[family.status]
  const rock = new Mesh(
    new ConeGeometry(1.1, 0.9, 9),
    new MeshStandardMaterial({ color: '#8e7465', roughness: 0.9, flatShading: true }),
  )
  rock.rotation.x = Math.PI
  rock.position.y = -0.42
  group.add(rock)
  const grass = new Mesh(
    new CylinderGeometry(1.12, 1.02, 0.22, 12),
    new MeshStandardMaterial({ color: style.glow, roughness: 0.82 }),
  )
  group.add(grass)
  group.userData = {
    type: 'island', islandId: family.id, visualState: family.status,
    shape: style.shape, glyph: style.glyph, glowColor: style.glow,
  }
  grass.userData = { ...group.userData, type: 'islandSurface' }
  group.add(addStateMarker(group, family.status, 1.1))
  return group
}

function buildStation(
  stage: UniverseModel['subjects'][number]['families'][number]['stages'][number],
  familyId: string,
): Group {
  const group = new Group()
  const position = layoutIsland(familyId, [stage.difficulty])[0]
  group.position.set(position.x, position.y + 1.4, position.z)
  const style = STATE_STYLE[stage.status]
  const body = new Mesh(
    stage.difficulty === 3 ? new ConeGeometry(0.32, 0.7, 6)
      : stage.difficulty === 2 ? new CylinderGeometry(0.3, 0.34, 0.55, 10)
        : new CylinderGeometry(0.26, 0.3, 0.4, 10),
    stateMaterial(stage.status),
  )
  body.userData = {
    type: 'stage', stageId: stage.id, islandId: familyId, topicId: stage.topicIds[0],
    visualState: stage.status, shape: style.shape, glyph: style.glyph, glowColor: style.glow,
    difficulty: stage.difficulty,
  }
  group.add(body)
  return group
}

export function buildUniverseScene(
  level: UniverseSceneLevel,
  model: UniverseModel,
  focusId?: string,
): UniverseScene {
  const root = new Group()
  root.name = `universe-${level}`
  addStarfield(root)
  const pickTargets: Object3D[] = []
  const disposed = new Set<Material>()

  if (level === 'universe') {
    for (const subject of model.subjects) {
      const planet = buildPlanet(subject)
      root.add(planet)
      planet.traverse((obj) => {
        if (obj.userData.type === 'planet') pickTargets.push(obj)
      })
    }
  } else if (level === 'planet') {
    const subject = model.subjects.find((item) => item.subject === focusId) ?? model.subjects[0]
    for (const family of subject?.families ?? []) {
      const island = buildIsland(family, subject.subject)
      root.add(island)
      island.traverse((obj) => {
        if (obj.userData.type === 'island') pickTargets.push(obj)
      })
    }
  } else {
    const subject = model.subjects.find((item) => item.families.some((family) => family.id === focusId))
    const family = subject?.families.find((item) => item.id === focusId)
    const path = new Mesh(
      new CylinderGeometry(0.06, 0.06, 4.2, 8),
      new MeshStandardMaterial({ color: '#d9c9a3', roughness: 0.92 }),
    )
    path.rotation.z = Math.PI / 2
    path.position.y = 1.5
    path.userData.type = 'path'
    root.add(path)
    for (const stage of family?.stages ?? []) {
      const station = buildStation(stage, focusId ?? '')
      root.add(station)
      station.traverse((obj) => {
        if (obj.userData.type === 'stage') pickTargets.push(obj)
      })
    }
  }

  return {
    root,
    pickTargets,
    getBounds: () => new Box3().setFromObject(root),
    dispose: () => {
      pickTargets.length = 0
      root.traverse((obj) => {
        const mesh = obj as Mesh
        if (!mesh.isMesh) return
        mesh.geometry?.dispose()
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        materials.forEach((material) => {
          if (material && !disposed.has(material)) {
            disposed.add(material)
            material.dispose()
          }
        })
      })
      root.clear()
    },
  }
}

export function disposeScene(scene: UniverseScene): void {
  scene.dispose()
}
