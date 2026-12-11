import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const generator = readFileSync(
  resolve(__dirname, '../../../../../assets/knowledge-universe/build_assets.py'),
  'utf8',
)

const loader = readFileSync(
  resolve(__dirname, '../UniverseAssets.ts'),
  'utf8',
)

describe('knowledge universe subject art reuse', () => {
  it('loads the richer castle subject buildings into the universe asset map', () => {
    for (const subject of [
      'chinese', 'mathematics', 'english', 'ethics_law',
      'art', 'pe_health', 'personal_social', 'information_technology',
    ]) {
      expect(loader).toContain(`'${subject}'`)
      expect(loader).toContain('-lv5.glb')
    }
  })
})

describe('knowledge universe art kit richness', () => {
  const dioramas = readFileSync(
    resolve(__dirname, '../../../../../assets/knowledge-universe/dioramas.py'),
    'utf8',
  )

  it('builds recognizable subject landmark assemblies, not single pins', () => {
    for (const name of [
      '_BookPage_', 'Pagoda', '_BookStack_', '_ScaleBeam',
      '_Brush_', '_TrackBed', '_Chimney', '_RobotAntenna',
    ]) {
      expect(dioramas).toContain(name)
    }
  })

  it('builds island landmark parts for every subject', () => {
    for (const subject of [
      'chinese', 'mathematics', 'english', 'ethics_law',
      'art', 'pe_health', 'personal_social', 'information_technology',
    ]) {
      expect(generator).toContain(subject)
    }
    expect(generator).toContain('def build_subject_worlds')
    expect(generator).toContain('_Island')
    expect(dioramas).toContain('_Tree')
    expect(dioramas).toContain('pebble_path')
  })

  it('builds stage props around the shared path', () => {
    expect(generator).toContain('StageStations_')
    expect(generator).toContain('build_stage_stations')
    expect(dioramas).toContain('pebble_path')
  })

  it('builds compound landmarks for universes, domains and close-up islands', () => {
    expect(generator).toContain('SUBJECTS')
    expect(generator).toContain('DOMAINS')
    expect(generator).toContain('CLOSEUPS')
    expect(generator).toContain("landmark-kit.glb")
    expect(dioramas).toContain('def build_closeup_cottage')
    expect(dioramas).toContain('def build_closeup_dome')
    expect(dioramas).toContain('def build_closeup_gate')
    expect(dioramas).toContain('def build_closeup_monument')
  })
})
