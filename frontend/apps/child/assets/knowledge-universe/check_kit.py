"""Run geometry checks for each compound landmark assembly in the generated kit.

Run from the repository root:
    python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
      --script frontend/apps/child/assets/knowledge-universe/check_kit.py \
      --blend frontend/apps/child/assets/knowledge-universe/model.blend

The all-object check treats separate named kits as one floating assembly, so this
script scopes check_geometry to each stable asset-name prefix.
"""
import json
import sys

SKILL_SCRIPTS = '/Users/vincentruan/.claude/skills/blender-modeler/scripts'
if SKILL_SCRIPTS not in sys.path:
    sys.path.insert(0, SKILL_SCRIPTS)

import bpy  # noqa: E402
import check_geometry  # noqa: E402

# The runtime places each close-up landmark separately on the shared C island;
# checking each landmark against its own origin creates false FLOATING errors
# because no island body is an object in that scoped set. Cottage/Dome/Gate are
# validated as one assembled close-up against the one shared surface instead.
CLOSEUP_ASSEMBLY = 'CloseUpAssembly_'

PREFIXES = [
    'Subject_chinese_', 'Subject_mathematics_', 'Subject_english_',
    'Subject_ethics_law_', 'Subject_art_', 'Subject_pe_health_',
    'Subject_personal_social_', 'Subject_information_technology_',
    'Domain_Fractions_', 'Domain_Geometry_', 'Domain_Number_',
    'Domain_Measurement_', 'Domain_Decimal_', 'Domain_Percentage_', 'Domain_Ratio_',
    CLOSEUP_ASSEMBLY,
    'HeroGlobe_',
]

reports = []
for prefix in PREFIXES:
    if prefix == CLOSEUP_ASSEMBLY:
        names = [obj.name for obj in bpy.data.objects
                 if obj.name == 'IslandLandmarks_Surface' or
                 obj.name.startswith(('CloseUp_Cottage_', 'CloseUp_Dome_',
                                      'CloseUp_Gate_', 'CloseUp_FractionMonument_'))]
    else:
        names = [obj.name for obj in bpy.data.objects if obj.name.startswith(prefix)]
    if not names:
        reports.append({'prefix': prefix, 'errors': 1, 'text': 'MISSING'})
        continue
    report = check_geometry.run(names=names, spec={'contact_tolerance': 0.03})
    reports.append({'prefix': prefix, 'summary': report['summary'], 'text': report['text']})

errors = sum(item.get('errors', item.get('summary', {}).get('errors', 0)) for item in reports)
print('KIT_GEOMETRY', json.dumps({'assemblies': len(reports), 'errors': errors}))
if errors:
    for item in reports:
        if item.get('errors', item.get('summary', {}).get('errors', 0)):
            print(item['prefix'], item.get('text', ''))
