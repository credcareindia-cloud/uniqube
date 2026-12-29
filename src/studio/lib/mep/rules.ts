import type { EngineRule } from '../foundation/ruleText'

const R = (id: string, module: string, name: string, logic: string): EngineRule => ({ id, module, name, logic })

export const MEP_RULES: EngineRule[] = [
  R('EL-01', 'Drawings', 'Client sheets first', 'If the project has its own lighting or power drawings, the symbols on them are counted. If not, lighting and power are laid out from the rooms on the floor plan.'),
  R('EL-02', 'Lighting', 'Number of lights', 'Lights = lux × room area ÷ (lumens × 0.6 × 0.8). Offices use 500 lux, kitchens and general rooms 300, toilets and living rooms 200, stores and bedrooms 150, corridors 100. A 600 × 600 panel gives 4,000 lumens, a downlight 1,100, a wet-area bulkhead 1,600.'),
  R('EL-03', 'Lighting', 'Switches and emergency', 'Each room has a switch beside its door, and another for every 12 lights up to three. Corridors, stairs and rooms of 60 m² or more take emergency lights. Every outside door takes an exit sign.'),
  R('EL-04', 'Lighting', 'Circuits', 'Up to 12 light points share a 10 A circuit in 20 mm conduit with 2.5 mm² wire. Each circuit starts at the distribution board and runs from light to light, square to the walls.'),
  R('EL-05', 'Power', 'Sockets', 'Twin sockets are spaced along the walls: one per 9 m² in offices, 6 m² in living rooms, 5 m² in bedrooms, 3 m² in kitchens, 20 m² in stores and corridors, and at least two in an occupied room.'),
  R('EL-06', 'Power', 'Circuits', 'Up to 8 sockets share a 20 A circuit with 4 mm² wire. Each air conditioner has its own 32 A circuit with 6 mm² wire in 25 mm conduit. Each water heater has its own 20 A circuit.'),
  R('EL-07', 'Conduit', 'Length', 'Conduit is the length drawn on the plan plus the drops: ceiling to socket at 400 mm, to switch at 1.3 m, and to the board at 1.8 m. Wire is three times the conduit length: live, neutral and earth.'),
  R('EL-08', 'Conduit', 'Accessories', 'A coupling every 3 m, a saddle every 1.2 m, a pull box every 25 m, and a bend at each turn. Each light has a junction box and each outlet a back box.'),
  R('EL-09', 'Boards', 'Board and main cable', 'The board takes every circuit plus 20% spare ways. The load counts lighting at 90%, sockets at 40%, heaters at 50% and air conditioning at 90%. The main cable is the first size that carries 125% of that current.'),
  R('EL-10', 'Allowance', 'Waste', 'Conduit, wire, pipe, duct and cable carry one allowance, 10% unless changed. Fittings and equipment carry none.'),
  R('EL-11', 'Data', 'Outlets', 'One twin data outlet per 12 m² in offices, living and general rooms, and a wireless point in rooms of 40 m² or more. Each outlet has its own Cat 6 cable back to the cabinet.'),
  R('ME-01', 'Air conditioning', 'Cooling load', 'Room area × the W/m² in Settings, 180 unless changed. Corridors take 60% of it, stores 40%, bedrooms 90%, kitchens 120% and server rooms 250%. Toilets and stairs are not cooled.'),
  R('ME-02', 'Air conditioning', 'Unit size', 'Up to 7 kW takes a wall split of 2.6, 3.5, 5.3 or 7 kW. Above that, ducted units of 10.5, 14 or 17.5 kW. The next size up is always used.'),
  R('ME-03', 'Air conditioning', 'Pipes and ducts', 'Refrigerant pipe runs from each indoor unit to an outdoor unit at the nearest outside wall, with a condensate drain beside it. Duct is sized for 5 m/s with one diffuser per 14 m².'),
  R('ME-04', 'Ventilation', 'Extract and fresh air', 'Wet rooms and kitchens take one extract fan per 15 m², ducted to the nearest outside wall, sized for 15 air changes an hour. Fresh air is 10 L/s for each person.'),
  R('PL-01', 'Plumbing', 'Fittings', 'A toilet has one WC place for each 4.5 m², and one basin for every two places. In a male toilet with three or more places, half become urinals. Bathrooms take a shower. A typed count replaces the plan count.'),
  R('PL-02', 'Plumbing', 'Water', 'Cold water runs from one riser to a valve in each wet room and on to each fitting. Hot water runs from a heater in the room to basins, showers and sinks, and is insulated.'),
  R('PL-03', 'Plumbing', 'Drainage', 'WCs drain in 110 mm pipe and the rest in 50 mm, to a stack on the nearest outside wall. Each stack has an inspection chamber outside. Chambers join in 160 mm drain with 10 m to the sewer.'),
  R('PL-04', 'Plumbing', 'Storage', 'One day of water at 50 L a person, with one booster pump set.'),
  R('FA-01', 'Fire alarm', 'Devices', 'One smoke detector for up to 60 m² in each room, and a heat detector in kitchens. Call points sit at the outside doors, sounders at one per 200 m² and in corridors, extinguishers at one per 200 m² and at least two.'),
  R('FA-02', 'Fire alarm', 'Loop', 'One cable loop leaves the panel, passes every device and comes back. Its drawn length plus the drops is the cable and conduit on the bill.'),
  R('MEP-01', 'Floors', 'Repeat floors', 'The floor plan is used for every floor, so quantities are multiplied by the number of floors. The main cable, tank, pump, chambers and earth pits are counted once.'),
  R('MEP-02', 'Changes', 'Typed counts', 'A count typed by the team stays when the estimate runs again. The conduit or pipe to that fitting scales with it.'),
]
