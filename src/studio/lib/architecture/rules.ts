import type { EngineRule } from '../foundation/ruleText'

const R = (id: string, module: string, name: string, logic: string): EngineRule => ({ id, module, name, logic })

export const ARCH_RULES: EngineRule[] = [
  R('AR-01', 'Measuring', 'Where it comes from', 'Walls, rooms, doors and windows come from the floor plan. Floor heights come from Settings, and clear heights and roof slopes from the structure. Every floor uses the same plan until another is added.'),
  R('AR-02', 'Measuring', 'External wall area', 'Outside face: wall length × full floor height, less doors and windows, plus the returns around each opening. Inside face: the same with the clear height.'),
  R('AR-03', 'Measuring', 'Partition area', 'Wall length × clear height, less openings. Boards are counted on both faces, insulation once.'),
  R('AR-04', 'Measuring', 'Room areas', 'Rooms, wet rooms, corridors and stores are counted. Stairs, lifts, shafts and voids are not. If no rooms were read, the building outline is used and a note says so.'),
  R('AR-05', 'Measuring', 'Openings', 'A door under 1200 mm is a single door, wider is a double door. A window under 1800 mm is hinged, wider is sliding. An opening with no symbol stays open and is not priced as a door or a window.'),
  R('AR-06', 'External walls', 'Layers', '12 mm cement board and vapour barrier outside, 150 mm rockwool between the studs, then 12.5 mm and 15 mm fire-rated gypsum inside. Joints, screws and corner beads follow the board area.'),
  R('AR-07', 'Partitions', 'Layers', '15 mm fire-rated gypsum on both faces and 150 mm rockwool between the studs. A face inside a wet room is taken off, because it has its own boards.'),
  R('AR-08', 'Wet rooms', 'Layers', '12 mm cement board and 12 mm moisture-resistant gypsum around the room to the clear height, less its doors and windows. The ceiling is moisture-resistant gypsum.'),
  R('AR-09', 'Ceilings', 'Ceilings', 'Fire-rated gypsum on a metal frame in dry rooms, moisture-resistant gypsum in wet rooms, with joints and screws.'),
  R('AR-10', 'Roof', 'Roof covering', '100 mm insulated sandwich panel on the slope area, or the outline of a flat roof. Flashing follows the edges and ridges, gutters follow the eaves, and downpipes follow the roof area each one drains.'),
  R('AR-11', 'Upper floors', 'Deck and topping', 'Metal deck on the building outline of every upper floor. The 80 mm concrete topping is priced with the finishes.'),
  R('AR-12', 'Finishes', 'Finishes', 'Render, paint, screed, waterproofing, tiles, adhesive, grout and skirting. They are priced, but stay outside the offer until Finishes is switched on in the BOQ.'),
  R('AR-13', 'Waste', 'Waste', 'Each material has its own waste percentage. The quantity shown is what has to be bought.'),
]
