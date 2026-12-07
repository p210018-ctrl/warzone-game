(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('07_pbr_texture_factory.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const TEXTURE_RESOLUTIONS = Object.freeze({
        low: 256,
        medium: 512,
        high: 512
    });

    const ARCHITECT_CONSTRAINTS = Object.freeze({
        blockSize: 100.0,
        outerRoadWidth: 12.0,
        sidewalkWidth: 4.0,
        buildableSize: 68.0,
        gridModule: 4.0,
        gridCellsPerSide: 17,
        floorHeight: 3.6,
        retailGroundHeight: 4.2,
        wallThickness: 0.4,
        cornerColumnSize: 0.6,
        coreShaftSize: 8.0,
        stairStepRiser: 0.2,
        stairStepTread: 0.3,
        doorWidth: 1.2,
        doorHeight: 2.2,
        windowSillHeight: 1.0,
        windowWidth: 2.4,
        windowHeight: 1.8,
        parapetHeight: 1.2,
        guardrailHeight: 1.1,
        balconyDepth: 1.2,
        alleyWidth: 8.0,
        containerLength: 12.0,
        containerWidth: 2.4,
        containerHeight: 2.6,
        containerLaneGap: 3.2,
        containerMaxStack: 4,
        gantryRailGauge: 24.0,
        warehouseWidth: 60.0,
        warehouseDepth: 40.0,
        viaductHeight: 10.8,
        viaductWidth: 16.0,
        viaductPierSpacing: 32.0,
        perimeterWallHeight: 14.4
    });

    const MATERIAL_PRESETS = Object.freeze({
        // ================= [保留：既有靶場與基礎戰術材質] =================
        concrete: {
            kind: 'concrete',
            colorHex: 0x697078,
            roughness: 0.90,
            metalness: 0.05,
            bumpScale: 0.035,
            repeat: { x: 1, y: 1 }
        },
        floor_concrete: {
            kind: 'concrete',
            colorHex: 0x565d66,
            roughness: 0.88,
            metalness: 0.08,
            bumpScale: 0.04,
            repeat: { x: 16, y: 16 }
        },
        wall_tactical: {
            kind: 'concrete',
            colorHex: 0x767d85,
            roughness: 0.84,
            metalness: 0.12,
            bumpScale: 0.045,
            repeat: { x: 2, y: 1 }
        },
        metal_container: {
            kind: 'metal',
            colorHex: 0x4b6378,
            roughness: 0.42,
            metalness: 0.78,
            bumpScale: 0.03,
            repeat: { x: 1, y: 1 }
        },
        metal_dark: {
            kind: 'metal',
            colorHex: 0x2a2f36,
            roughness: 0.36,
            metalness: 0.85,
            bumpScale: 0.02,
            repeat: { x: 1, y: 1 }
        },
        hazard_barrel: {
            kind: 'hazard',
            colorHex: 0xc92a2a,
            roughness: 0.40,
            metalness: 0.65,
            bumpScale: 0.03,
            repeat: { x: 1, y: 1 }
        },
        wood_crate: {
            kind: 'wood',
            colorHex: 0x7d5c3e,
            roughness: 0.82,
            metalness: 0.06,
            bumpScale: 0.045,
            repeat: { x: 1, y: 1 }
        },
        dirt_ground: {
            kind: 'dirt',
            colorHex: 0x6b5d4b,
            roughness: 0.94,
            metalness: 0.02,
            bumpScale: 0.05,
            repeat: { x: 12, y: 12 }
        },
        camo_cloth: {
            kind: 'camo',
            colorHex: 0x465242,
            roughness: 0.86,
            metalness: 0.04,
            bumpScale: 0.025,
            repeat: { x: 1, y: 1 }
        },
        armor_plate: {
            kind: 'metal',
            colorHex: 0x353c45,
            roughness: 0.34,
            metalness: 0.82,
            bumpScale: 0.02,
            repeat: { x: 1, y: 1 }
        },

        // ================= [保留並強化：戰區大地圖基礎材質] =================
        metal_container_instanced: {
            kind: 'rusted_metal',
            colorHex: 0xffffff,
            roughness: 0.52,
            metalness: 0.72,
            bumpScale: 0.035,
            repeat: { x: 1, y: 1 }
        },
        metal_rusted: {
            kind: 'rusted_metal',
            colorHex: 0x8f7d72,
            roughness: 0.68,
            metalness: 0.60,
            bumpScale: 0.038,
            repeat: { x: 1, y: 1 }
        },
        gantry_steel: {
            kind: 'rusted_metal',
            colorHex: 0xb87828,
            roughness: 0.48,
            metalness: 0.76,
            bumpScale: 0.03,
            repeat: { x: 1, y: 2 }
        },
        gantry_blue: {
            kind: 'rusted_metal',
            colorHex: 0x1d5285,
            roughness: 0.44,
            metalness: 0.74,
            bumpScale: 0.03,
            repeat: { x: 1, y: 2 }
        },
        asphalt: {
            kind: 'asphalt',
            colorHex: 0x3c4147,
            roughness: 0.90,
            metalness: 0.05,
            bumpScale: 0.035,
            repeat: { x: 24, y: 24 }
        },
        asphalt_road: {
            kind: 'asphalt_road',
            colorHex: 0x43484f,
            roughness: 0.88,
            metalness: 0.06,
            bumpScale: 0.035,
            repeat: { x: 1, y: 32 }
        },
        asphalt_four_lane: {
            kind: 'asphalt_four_lane',
            colorHex: 0x383e46,
            roughness: 0.88,
            metalness: 0.06,
            bumpScale: 0.036,
            repeat: { x: 1, y: 16 }
        },
        asphalt_alley: {
            kind: 'asphalt_alley',
            colorHex: 0x3f454d,
            roughness: 0.90,
            metalness: 0.05,
            bumpScale: 0.038,
            repeat: { x: 1, y: 12 }
        },
        building_facade: {
            kind: 'building_facade',
            colorHex: 0xcbd3dc,
            roughness: 0.56,
            metalness: 0.36,
            bumpScale: 0.03,
            repeat: { x: 2, y: 1 }
        },
        concrete_tunnel: {
            kind: 'concrete',
            colorHex: 0x454b52,
            roughness: 0.86,
            metalness: 0.10,
            bumpScale: 0.05,
            repeat: { x: 4, y: 2 }
        },
        sandbag: {
            kind: 'sandbag',
            colorHex: 0x9c8c72,
            roughness: 0.93,
            metalness: 0.02,
            bumpScale: 0.045,
            repeat: { x: 2, y: 1 }
        },
        terrain_hill: {
            kind: 'terrain_hill',
            colorHex: 0x5d6457,
            roughness: 0.95,
            metalness: 0.02,
            bumpScale: 0.06,
            repeat: { x: 48, y: 48 }
        },

        // ================= [新增：四大工程約束與 2000x2000 七大都市分區 PBR 材質] =================
        rc_column: {
            kind: 'rc_column',
            colorHex: 0x7b838d,
            roughness: 0.84,
            metalness: 0.10,
            bumpScale: 0.042,
            repeat: { x: 1, y: 4 }
        },
        sidewalk_paver: {
            kind: 'sidewalk_paver',
            colorHex: 0x8c939b,
            roughness: 0.86,
            metalness: 0.06,
            bumpScale: 0.032,
            repeat: { x: 2, y: 25 }
        },
        structural_steel: {
            kind: 'structural_steel',
            colorHex: 0x262c34,
            roughness: 0.38,
            metalness: 0.84,
            bumpScale: 0.024,
            repeat: { x: 1, y: 4 }
        },
        truss_steel_silver: {
            kind: 'structural_steel',
            colorHex: 0x9aa5b1,
            roughness: 0.32,
            metalness: 0.86,
            bumpScale: 0.022,
            repeat: { x: 1, y: 6 }
        },
        stair_tread_nonslip: {
            kind: 'stair_tread_nonslip',
            colorHex: 0x555d66,
            roughness: 0.72,
            metalness: 0.45,
            bumpScale: 0.05,
            repeat: { x: 2, y: 1 }
        },
        elevator_shaft_wall: {
            kind: 'elevator_shaft_wall',
            colorHex: 0x68707a,
            roughness: 0.46,
            metalness: 0.68,
            bumpScale: 0.028,
            repeat: { x: 2, y: 8 }
        },
        facade_standard_module: {
            kind: 'facade_standard_module',
            colorHex: 0xc2cbd4,
            roughness: 0.54,
            metalness: 0.34,
            bumpScale: 0.036,
            repeat: { x: 1, y: 1 }
        },
        atrium_glass: {
            kind: 'atrium_glass',
            colorHex: 0x628fb5,
            roughness: 0.14,
            metalness: 0.82,
            bumpScale: 0.015,
            repeat: { x: 4, y: 3 }
        },
        mall_stone_floor: {
            kind: 'mall_stone_floor',
            colorHex: 0xa4abb3,
            roughness: 0.34,
            metalness: 0.16,
            bumpScale: 0.02,
            repeat: { x: 16, y: 16 }
        },
        curtain_glass_blue: {
            kind: 'curtain_glass_blue',
            colorHex: 0x3b668f,
            roughness: 0.16,
            metalness: 0.84,
            bumpScale: 0.018,
            repeat: { x: 2, y: 4 }
        },
        curtain_louver_alu: {
            kind: 'curtain_louver_alu',
            colorHex: 0xb8c1cb,
            roughness: 0.36,
            metalness: 0.72,
            bumpScale: 0.034,
            repeat: { x: 2, y: 4 }
        },
        curtain_exoskeleton: {
            kind: 'curtain_exoskeleton',
            colorHex: 0x526170,
            roughness: 0.28,
            metalness: 0.78,
            bumpScale: 0.03,
            repeat: { x: 2, y: 4 }
        },
        helipad_deck: {
            kind: 'helipad_deck',
            colorHex: 0x505760,
            roughness: 0.84,
            metalness: 0.12,
            bumpScale: 0.032,
            repeat: { x: 1, y: 1 }
        },
        roof_membrane: {
            kind: 'roof_membrane',
            colorHex: 0x5a6068,
            roughness: 0.90,
            metalness: 0.06,
            bumpScale: 0.04,
            repeat: { x: 8, y: 8 }
        },
        shopfront_shutter: {
            kind: 'shopfront_shutter',
            colorHex: 0x7c858f,
            roughness: 0.48,
            metalness: 0.64,
            bumpScale: 0.04,
            repeat: { x: 2, y: 1 }
        },
        balcony_concrete: {
            kind: 'concrete',
            colorHex: 0x9aa2ab,
            roughness: 0.80,
            metalness: 0.12,
            bumpScale: 0.03,
            repeat: { x: 2, y: 1 }
        },
        terrace_tile: {
            kind: 'terrace_tile',
            colorHex: 0x969da6,
            roughness: 0.76,
            metalness: 0.10,
            bumpScale: 0.034,
            repeat: { x: 4, y: 4 }
        },
        granite_planter: {
            kind: 'granite_planter',
            colorHex: 0x52575e,
            roughness: 0.68,
            metalness: 0.14,
            bumpScale: 0.038,
            repeat: { x: 2, y: 1 }
        },
        ramp_grooved_concrete: {
            kind: 'ramp_grooved_concrete',
            colorHex: 0x626972,
            roughness: 0.88,
            metalness: 0.08,
            bumpScale: 0.055,
            repeat: { x: 2, y: 8 }
        },
        warehouse_cladding: {
            kind: 'warehouse_cladding',
            colorHex: 0x4b5c6b,
            roughness: 0.54,
            metalness: 0.66,
            bumpScale: 0.042,
            repeat: { x: 8, y: 3 }
        },
        port_concrete_apron: {
            kind: 'port_concrete_apron',
            colorHex: 0x697079,
            roughness: 0.88,
            metalness: 0.08,
            bumpScale: 0.038,
            repeat: { x: 10, y: 10 }
        },
        viaduct_deck: {
            kind: 'asphalt_four_lane',
            colorHex: 0x353b42,
            roughness: 0.86,
            metalness: 0.08,
            bumpScale: 0.035,
            repeat: { x: 1, y: 12 }
        },
        bridge_pier_concrete: {
            kind: 'rc_column',
            colorHex: 0x6c737c,
            roughness: 0.86,
            metalness: 0.08,
            bumpScale: 0.045,
            repeat: { x: 2, y: 3 }
        },
        plaza_paver: {
            kind: 'sidewalk_paver',
            colorHex: 0x828991,
            roughness: 0.82,
            metalness: 0.08,
            bumpScale: 0.03,
            repeat: { x: 14, y: 14 }
        },
        medical_tent_cloth: {
            kind: 'medical_tent_cloth',
            colorHex: 0xd8ddd8,
            roughness: 0.88,
            metalness: 0.02,
            bumpScale: 0.026,
            repeat: { x: 1, y: 1 }
        },
        blast_wall_precast: {
            kind: 'blast_wall_precast',
            colorHex: 0x5d646d,
            roughness: 0.88,
            metalness: 0.12,
            bumpScale: 0.055,
            repeat: { x: 1, y: 2 }
        }
    });

    const ZONE_PBR_PALETTES = Object.freeze({
        landmark_sky_tower: {
            atriumGlass: 'atrium_glass',
            atriumFloor: 'mall_stone_floor',
            trussSteel: 'truss_steel_silver',
            coreColumn: 'structural_steel',
            slabConcrete: 'rc_column'
        },
        financial_cbd: {
            curtainPrimary: 'curtain_glass_blue',
            curtainSecondary: 'curtain_louver_alu',
            curtainExoskeleton: 'curtain_exoskeleton',
            roof: 'roof_membrane',
            helipad: 'helipad_deck',
            column: 'rc_column'
        },
        commercial_residential: {
            groundRetail: 'shopfront_shutter',
            upperFacade: 'facade_standard_module',
            balcony: 'balcony_concrete',
            alley: 'asphalt_alley',
            column: 'rc_column'
        },
        tech_park_setback: {
            facade: 'facade_standard_module',
            terrace: 'terrace_tile',
            planter: 'granite_planter',
            ramp: 'ramp_grooved_concrete',
            skylight: 'atrium_glass'
        },
        automated_port: {
            apron: 'port_concrete_apron',
            container: 'metal_container_instanced',
            gantry: 'gantry_blue',
            warehouse: 'warehouse_cladding',
            steelColumn: 'structural_steel'
        },
        elevated_viaduct: {
            deck: 'viaduct_deck',
            pier: 'bridge_pier_concrete',
            barrier: 'rc_column',
            roadBelow: 'asphalt_four_lane'
        },
        civic_perimeter: {
            plaza: 'plaza_paver',
            sandbag: 'sandbag',
            medicalTent: 'medical_tent_cloth',
            blastWall: 'blast_wall_precast',
            watchtower: 'structural_steel'
        }
    });

    function createSeededRandom(seed) {
        let state = (seed >>> 0) || 1337;
        return function nextRand() {
            state = (state * 1664525 + 1013904223) >>> 0;
            return state / 4294967296;
        };
    }

    function createCanvas(size) {
        const doc = global.document;
        const canvas = doc.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        return canvas;
    }

    function generatePBRMaps(kind, size, seed) {
        const THREE = global.THREE;
        const rand = createSeededRandom(seed);

        const colorCanvas = createCanvas(size);
        const roughCanvas = createCanvas(size);
        const bumpCanvas = createCanvas(size);

        const cCtx = colorCanvas.getContext('2d');
        const rCtx = roughCanvas.getContext('2d');
        const bCtx = bumpCanvas.getContext('2d');

        cCtx.fillStyle = '#d8d8d8';
        cCtx.fillRect(0, 0, size, size);

        rCtx.fillStyle = '#c8c8c8';
        rCtx.fillRect(0, 0, size, size);

        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, size, size);

        if (kind === 'concrete' || kind === 'rc_column') {
            const speckCount = Math.floor(size * size * 0.08);
            for (let i = 0; i < speckCount; i = i + 1) {
                const x = Math.floor(rand() * size);
                const y = Math.floor(rand() * size);
                const r = 1 + Math.floor(rand() * 2);
                const v = 175 + Math.floor(rand() * 65);
                cCtx.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.35)';
                cCtx.fillRect(x, y, r, r);

                const rv = 185 + Math.floor(rand() * 65);
                rCtx.fillStyle = 'rgba(' + rv + ',' + rv + ',' + rv + ',0.45)';
                rCtx.fillRect(x, y, r, r);

                const bv = 95 + Math.floor(rand() * 66);
                bCtx.fillStyle = 'rgba(' + bv + ',' + bv + ',' + bv + ',0.5)';
                bCtx.fillRect(x, y, r, r);
            }

            const gridStep = Math.max(64, Math.floor(size / 4));
            cCtx.strokeStyle = 'rgba(40, 44, 48, 0.35)';
            cCtx.lineWidth = Math.max(1, Math.floor(size / 256));
            bCtx.strokeStyle = 'rgba(30, 30, 30, 0.75)';
            bCtx.lineWidth = cCtx.lineWidth;

            for (let g = gridStep; g < size; g = g + gridStep) {
                cCtx.beginPath();
                cCtx.moveTo(g, 0);
                cCtx.lineTo(g, size);
                cCtx.moveTo(0, g);
                cCtx.lineTo(size, g);
                cCtx.stroke();

                bCtx.beginPath();
                bCtx.moveTo(g, 0);
                bCtx.lineTo(g, size);
                bCtx.moveTo(0, g);
                bCtx.lineTo(size, g);
                bCtx.stroke();
            }

            if (kind === 'rc_column') {
                const holeInset = Math.floor(gridStep * 0.22);
                const holeRad = Math.max(2, Math.floor(size / 128));
                for (let gy = 0; gy < size; gy = gy + gridStep) {
                    for (let gx = 0; gx < size; gx = gx + gridStep) {
                        const pts = [
                            [gx + holeInset, gy + holeInset],
                            [gx + gridStep - holeInset, gy + holeInset],
                            [gx + holeInset, gy + gridStep - holeInset],
                            [gx + gridStep - holeInset, gy + gridStep - holeInset]
                        ];
                        for (let p = 0; p < pts.length; p = p + 1) {
                            cCtx.fillStyle = 'rgba(28, 32, 36, 0.55)';
                            cCtx.beginPath();
                            cCtx.arc(pts[p][0], pts[p][1], holeRad, 0, Math.PI * 2);
                            cCtx.fill();

                            bCtx.fillStyle = '#181818';
                            bCtx.beginPath();
                            bCtx.arc(pts[p][0], pts[p][1], holeRad + 1, 0, Math.PI * 2);
                            bCtx.fill();
                        }
                    }
                }
            } else {
                for (let c = 0; c < 5; c = c + 1) {
                    let cx = rand() * size;
                    let cy = rand() * size;
                    cCtx.strokeStyle = 'rgba(35, 38, 42, 0.42)';
                    bCtx.strokeStyle = 'rgba(20, 20, 20, 0.85)';
                    cCtx.lineWidth = 1;
                    bCtx.lineWidth = 1.2;
                    cCtx.beginPath();
                    bCtx.beginPath();
                    cCtx.moveTo(cx, cy);
                    bCtx.moveTo(cx, cy);
                    for (let s = 0; s < 8; s = s + 1) {
                        cx += (rand() - 0.5) * 28;
                        cy += (rand() - 0.5) * 28;
                        cCtx.lineTo(cx, cy);
                        bCtx.lineTo(cx, cy);
                    }
                    cCtx.stroke();
                    bCtx.stroke();
                }
            }
        } else if (kind === 'metal' || kind === 'rusted_metal' || kind === 'warehouse_cladding') {
            const ribCount = kind === 'warehouse_cladding' ? 16 : 12;
            const ribWidth = size / ribCount;
            for (let i = 0; i < ribCount; i = i + 1) {
                const x0 = i * ribWidth;
                const grad = cCtx.createLinearGradient(x0, 0, x0 + ribWidth, 0);
                grad.addColorStop(0, 'rgba(20, 24, 28, 0.35)');
                grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
                grad.addColorStop(1, 'rgba(20, 24, 28, 0.35)');
                cCtx.fillStyle = grad;
                cCtx.fillRect(x0, 0, ribWidth, size);

                const bGrad = bCtx.createLinearGradient(x0, 0, x0 + ribWidth, 0);
                bGrad.addColorStop(0, '#454545');
                bGrad.addColorStop(0.5, '#d8d8d8');
                bGrad.addColorStop(1, '#454545');
                bCtx.fillStyle = bGrad;
                bCtx.fillRect(x0, 0, ribWidth, size);
            }

            rCtx.fillStyle = '#787878';
            rCtx.fillRect(0, 0, size, size);

            for (let s = 0; s < 45; s = s + 1) {
                const sx = rand() * size;
                const sy = rand() * size;
                const len = 10 + rand() * 32;
                const ang = (rand() - 0.5) * 0.6;
                const ex = sx + Math.cos(ang) * len;
                const ey = sy + Math.sin(ang) * len;

                cCtx.strokeStyle = 'rgba(240, 246, 255, 0.28)';
                cCtx.lineWidth = 1;
                cCtx.beginPath();
                cCtx.moveTo(sx, sy);
                cCtx.lineTo(ex, ey);
                cCtx.stroke();

                rCtx.strokeStyle = 'rgba(45, 45, 45, 0.55)';
                rCtx.beginPath();
                rCtx.moveTo(sx, sy);
                rCtx.lineTo(ex, ey);
                rCtx.stroke();
            }

            if (kind === 'rusted_metal') {
                const edgeGrad = cCtx.createLinearGradient(0, size * 0.72, 0, size);
                edgeGrad.addColorStop(0, 'rgba(122, 58, 28, 0)');
                edgeGrad.addColorStop(1, 'rgba(98, 44, 20, 0.45)');
                cCtx.fillStyle = edgeGrad;
                cCtx.fillRect(0, size * 0.72, size, size * 0.28);

                for (let r = 0; r < 22; r = r + 1) {
                    const rx = rand() * size;
                    const ry = rand() * size;
                    const rad = 6 + rand() * (size * 0.08);
                    const rustGrad = cCtx.createRadialGradient(rx, ry, rad * 0.1, rx, ry, rad);
                    rustGrad.addColorStop(0, 'rgba(116, 52, 24, 0.52)');
                    rustGrad.addColorStop(0.6, 'rgba(145, 68, 30, 0.28)');
                    rustGrad.addColorStop(1, 'rgba(145, 68, 30, 0)');
                    cCtx.fillStyle = rustGrad;
                    cCtx.beginPath();
                    cCtx.arc(rx, ry, rad, 0, Math.PI * 2);
                    cCtx.fill();

                    rCtx.fillStyle = 'rgba(232, 232, 232, 0.65)';
                    rCtx.beginPath();
                    rCtx.arc(rx, ry, rad * 0.85, 0, Math.PI * 2);
                    rCtx.fill();

                    bCtx.fillStyle = 'rgba(42, 42, 42, 0.55)';
                    bCtx.beginPath();
                    bCtx.arc(rx, ry, rad * 0.5, 0, Math.PI * 2);
                    bCtx.fill();
                }
            }
        } else if (kind === 'structural_steel' || kind === 'elevator_shaft_wall') {
            cCtx.fillStyle = '#cfd4da';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = kind === 'structural_steel' ? '#585858' : '#6c6c6c';
            rCtx.fillRect(0, 0, size, size);

            for (let y = 0; y < size; y = y + 2) {
                const v = 190 + Math.floor((rand() - 0.5) * 32);
                cCtx.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 4) + ',0.25)';
                cCtx.fillRect(0, y, size, 1);
            }

            const panelCount = kind === 'structural_steel' ? 2 : 4;
            const panelW = size / panelCount;
            for (let p = 0; p < panelCount; p = p + 1) {
                const px = p * panelW;
                cCtx.strokeStyle = 'rgba(30, 34, 40, 0.55)';
                cCtx.lineWidth = 2;
                cCtx.strokeRect(px + 1, 1, panelW - 2, size - 2);
                bCtx.strokeStyle = '#262626';
                bCtx.lineWidth = 2;
                bCtx.strokeRect(px + 1, 1, panelW - 2, size - 2);

                const rivetStep = Math.max(16, Math.floor(size / 16));
                for (let ry = rivetStep; ry < size; ry = ry + rivetStep) {
                    cCtx.fillStyle = 'rgba(240, 245, 250, 0.5)';
                    cCtx.fillRect(px + 6, ry, 3, 3);
                    cCtx.fillRect(px + panelW - 9, ry, 3, 3);
                    bCtx.fillStyle = '#e0e0e0';
                    bCtx.fillRect(px + 6, ry, 3, 3);
                    bCtx.fillRect(px + panelW - 9, ry, 3, 3);
                }
            }
        } else if (kind === 'asphalt' || kind === 'asphalt_road' || kind === 'asphalt_four_lane' || kind === 'asphalt_alley') {
            cCtx.fillStyle = '#9a9ea4';
            cCtx.fillRect(0, 0, size, size);

            rCtx.fillStyle = '#dedede';
            rCtx.fillRect(0, 0, size, size);

            const aggCount = Math.floor(size * size * 0.14);
            for (let i = 0; i < aggCount; i = i + 1) {
                const x = Math.floor(rand() * size);
                const y = Math.floor(rand() * size);
                const r = 1 + Math.floor(rand() * 2);
                const tone = 115 + Math.floor(rand() * 95);
                cCtx.fillStyle = 'rgba(' + tone + ',' + tone + ',' + (tone + 4) + ',0.42)';
                cCtx.fillRect(x, y, r, r);

                const bTone = 85 + Math.floor(rand() * 86);
                bCtx.fillStyle = 'rgba(' + bTone + ',' + bTone + ',' + bTone + ',0.55)';
                bCtx.fillRect(x, y, r, r);
            }

            const trackOffsets = kind === 'asphalt_four_lane'
                ? [size * 0.16, size * 0.38, size * 0.62, size * 0.84]
                : [size * 0.28, size * 0.72];
            for (let t = 0; t < trackOffsets.length; t = t + 1) {
                const tx = trackOffsets[t];
                const trackGrad = cCtx.createLinearGradient(tx - size * 0.06, 0, tx + size * 0.06, 0);
                trackGrad.addColorStop(0, 'rgba(30, 32, 36, 0)');
                trackGrad.addColorStop(0.5, 'rgba(30, 32, 36, 0.22)');
                trackGrad.addColorStop(1, 'rgba(30, 32, 36, 0)');
                cCtx.fillStyle = trackGrad;
                cCtx.fillRect(tx - size * 0.06, 0, size * 0.12, size);

                rCtx.fillStyle = 'rgba(130, 130, 130, 0.25)';
                rCtx.fillRect(tx - size * 0.05, 0, size * 0.10, size);
            }

            if (kind === 'asphalt_road' || kind === 'asphalt_four_lane') {
                const edgeMargin = Math.floor(size * 0.045);
                const lineW = Math.max(3, Math.floor(size * 0.018));

                cCtx.fillStyle = 'rgba(232, 236, 240, 0.84)';
                cCtx.fillRect(edgeMargin, 0, lineW, size);
                cCtx.fillRect(size - edgeMargin - lineW, 0, lineW, size);

                const centerW = Math.max(3, Math.floor(size * 0.016));
                cCtx.fillStyle = 'rgba(235, 182, 42, 0.90)';
                if (kind === 'asphalt_four_lane') {
                    cCtx.fillRect(Math.floor(size * 0.5 - centerW * 1.4), 0, centerW, size);
                    cCtx.fillRect(Math.floor(size * 0.5 + centerW * 0.4), 0, centerW, size);

                    const dashH = Math.floor(size * 0.22);
                    const dashGap = Math.floor(size * 0.22);
                    cCtx.fillStyle = 'rgba(225, 230, 238, 0.72)';
                    for (let y = Math.floor(dashGap * 0.5); y < size; y = y + dashH + dashGap) {
                        cCtx.fillRect(Math.floor(size * 0.26 - centerW * 0.5), y, centerW, dashH);
                        cCtx.fillRect(Math.floor(size * 0.74 - centerW * 0.5), y, centerW, dashH);
                    }
                } else {
                    const dashH = Math.floor(size * 0.28);
                    const dashGap = Math.floor(size * 0.22);
                    for (let y = Math.floor(dashGap * 0.5); y < size; y = y + dashH + dashGap) {
                        cCtx.fillRect(Math.floor(size * 0.5 - centerW * 1.4), y, centerW, dashH);
                        cCtx.fillRect(Math.floor(size * 0.5 + centerW * 0.4), y, centerW, dashH);
                    }
                }

                for (let w = 0; w < 90; w = w + 1) {
                    const wx = rand() * size;
                    const wy = rand() * size;
                    const wr = 2 + rand() * 5;
                    cCtx.fillStyle = 'rgba(145, 150, 156, 0.45)';
                    cCtx.fillRect(wx, wy, wr, wr);
                }
            } else if (kind === 'asphalt_alley') {
                const grateW = Math.floor(size * 0.08);
                const grateX = Math.floor(size * 0.5 - grateW * 0.5);
                cCtx.fillStyle = '#2c3036';
                cCtx.fillRect(grateX, 0, grateW, size);
                bCtx.fillStyle = '#202020';
                for (let gy = 4; gy < size; gy = gy + 12) {
                    bCtx.fillRect(grateX + 3, gy, grateW - 6, 5);
                }
            }
        } else if (kind === 'facade_standard_module') {
            // 嚴格對應 4.0m 寬 × 3.6m 高標準立面單元：離地 1.0m 設 2.4m × 1.8m 窗洞
            cCtx.fillStyle = '#c4cbd2';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#d8d8d8';
            rCtx.fillRect(0, 0, size, size);

            const wx = Math.floor(size * (0.8 / 4.0));
            const ww = Math.floor(size * (2.4 / 4.0));
            const wy = Math.floor(size * (0.8 / 3.6));
            const wh = Math.floor(size * (1.8 / 3.6));

            cCtx.fillStyle = '#262d35';
            cCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
            bCtx.fillStyle = '#222222';
            bCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

            const glassGrad = cCtx.createLinearGradient(wx, wy, wx + ww, wy + wh);
            glassGrad.addColorStop(0, '#364b5e');
            glassGrad.addColorStop(0.55, '#4d6a82');
            glassGrad.addColorStop(1, '#263645');
            cCtx.fillStyle = glassGrad;
            cCtx.fillRect(wx, wy, ww, wh);

            rCtx.fillStyle = '#202020';
            rCtx.fillRect(wx, wy, ww, wh);
            bCtx.fillStyle = '#525252';
            bCtx.fillRect(wx, wy, ww, wh);

            const mullionW = Math.max(3, Math.floor(size * 0.018));
            cCtx.fillStyle = '#3c444d';
            cCtx.fillRect(wx + Math.floor(ww * 0.5 - mullionW * 0.5), wy, mullionW, wh);
            cCtx.fillRect(wx, wy + Math.floor(wh * 0.65), ww, mullionW);
            rCtx.fillStyle = '#848484';
            rCtx.fillRect(wx + Math.floor(ww * 0.5 - mullionW * 0.5), wy, mullionW, wh);
        } else if (kind === 'building_facade' || kind === 'curtain_glass_blue' || kind === 'curtain_louver_alu' || kind === 'curtain_exoskeleton') {
            cCtx.fillStyle = kind === 'curtain_glass_blue' ? '#1f3347' : '#aeb6bf';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = kind === 'curtain_glass_blue' ? '#383838' : '#d6d6d6';
            rCtx.fillRect(0, 0, size, size);

            const cols = 4;
            const rows = kind === 'building_facade' ? 2 : 4;
            const cellW = size / cols;
            const cellH = size / rows;
            const padX = kind === 'curtain_glass_blue' ? Math.max(2, Math.floor(cellW * 0.04)) : Math.floor(cellW * 0.14);
            const padTop = kind === 'curtain_glass_blue' ? Math.max(2, Math.floor(cellH * 0.08)) : Math.floor(cellH * 0.18);
            const padBot = kind === 'curtain_glass_blue' ? Math.max(2, Math.floor(cellH * 0.08)) : Math.floor(cellH * 0.22);

            for (let row = 0; row < rows; row = row + 1) {
                for (let col = 0; col < cols; col = col + 1) {
                    const wx = col * cellW + padX;
                    const wy = row * cellH + padTop;
                    const ww = cellW - padX * 2;
                    const wh = cellH - padTop - padBot;

                    cCtx.fillStyle = '#222932';
                    cCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
                    bCtx.fillStyle = '#2e2e2e';
                    bCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

                    const glassGrad = cCtx.createLinearGradient(wx, wy, wx + ww, wy + wh);
                    if (kind === 'curtain_glass_blue') {
                        glassGrad.addColorStop(0, '#2a5680');
                        glassGrad.addColorStop(0.5, '#4682b4');
                        glassGrad.addColorStop(1, '#1c3b59');
                    } else if (rand() > 0.25) {
                        glassGrad.addColorStop(0, '#3a4c5e');
                        glassGrad.addColorStop(0.5, '#4e677d');
                        glassGrad.addColorStop(1, '#2b3947');
                    } else {
                        glassGrad.addColorStop(0, '#5a6e7d');
                        glassGrad.addColorStop(1, '#3b4c59');
                    }
                    cCtx.fillStyle = glassGrad;
                    cCtx.fillRect(wx, wy, ww, wh);

                    rCtx.fillStyle = '#222222';
                    rCtx.fillRect(wx, wy, ww, wh);
                    bCtx.fillStyle = '#585858';
                    bCtx.fillRect(wx, wy, ww, wh);

                    const mullionW = Math.max(2, Math.floor(ww * 0.06));
                    cCtx.fillStyle = '#434b54';
                    cCtx.fillRect(wx + Math.floor(ww * 0.5 - mullionW * 0.5), wy, mullionW, wh);
                }
            }

            if (kind === 'curtain_louver_alu') {
                const finStep = Math.max(6, Math.floor(size / 32));
                for (let x = 0; x < size; x = x + finStep) {
                    cCtx.fillStyle = 'rgba(225, 232, 240, 0.65)';
                    cCtx.fillRect(x, 0, 2, size);
                    bCtx.fillStyle = '#d4d4d4';
                    bCtx.fillRect(x, 0, 2, size);
                }
            } else if (kind === 'curtain_exoskeleton') {
                cCtx.strokeStyle = '#181c22';
                cCtx.lineWidth = Math.max(4, Math.floor(size * 0.025));
                cCtx.strokeRect(0, 0, size, size);
                cCtx.beginPath();
                cCtx.moveTo(0, 0);
                cCtx.lineTo(size, size);
                cCtx.moveTo(size, 0);
                cCtx.lineTo(0, size);
                cCtx.stroke();

                bCtx.strokeStyle = '#ececec';
                bCtx.lineWidth = cCtx.lineWidth;
                bCtx.strokeRect(0, 0, size, size);
                bCtx.beginPath();
                bCtx.moveTo(0, 0);
                bCtx.lineTo(size, size);
                bCtx.moveTo(size, 0);
                bCtx.lineTo(0, size);
                bCtx.stroke();
            }
        } else if (kind === 'atrium_glass') {
            cCtx.fillStyle = '#5c8cb5';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#1c1c1c';
            rCtx.fillRect(0, 0, size, size);

            const grid = 4;
            const step = size / grid;
            cCtx.strokeStyle = '#2d3742';
            cCtx.lineWidth = Math.max(3, Math.floor(size / 96));
            bCtx.strokeStyle = '#d0d0d0';
            bCtx.lineWidth = cCtx.lineWidth;
            for (let g = 0; g <= grid; g = g + 1) {
                const p = g * step;
                cCtx.beginPath(); cCtx.moveTo(p, 0); cCtx.lineTo(p, size); cCtx.stroke();
                cCtx.beginPath(); cCtx.moveTo(0, p); cCtx.lineTo(size, p); cCtx.stroke();
                bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, size); bCtx.stroke();
                bCtx.beginPath(); bCtx.moveTo(0, p); bCtx.lineTo(size, p); bCtx.stroke();
            }
        } else if (kind === 'sidewalk_paver' || kind === 'terrace_tile' || kind === 'mall_stone_floor' || kind === 'port_concrete_apron') {
            cCtx.fillStyle = '#c8ced4';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = kind === 'mall_stone_floor' ? '#585858' : '#c8c8c8';
            rCtx.fillRect(0, 0, size, size);

            const tiles = kind === 'port_concrete_apron' ? 2 : 4;
            const tileW = size / tiles;
            for (let ty = 0; ty < tiles; ty = ty + 1) {
                for (let tx = 0; tx < tiles; tx = tx + 1) {
                    const shade = 192 + Math.floor((rand() - 0.5) * 26);
                    cCtx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + (shade + 3) + ')';
                    cCtx.fillRect(tx * tileW + 2, ty * tileW + 2, tileW - 4, tileW - 4);
                }
            }

            cCtx.strokeStyle = 'rgba(42, 46, 52, 0.55)';
            cCtx.lineWidth = 2;
            bCtx.strokeStyle = '#282828';
            bCtx.lineWidth = 3;
            for (let g = 0; g <= tiles; g = g + 1) {
                const p = g * tileW;
                cCtx.beginPath(); cCtx.moveTo(p, 0); cCtx.lineTo(p, size); cCtx.stroke();
                cCtx.beginPath(); cCtx.moveTo(0, p); cCtx.lineTo(size, p); cCtx.stroke();
                bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, size); bCtx.stroke();
                bCtx.beginPath(); bCtx.moveTo(0, p); bCtx.lineTo(size, p); bCtx.stroke();
            }

            if (kind === 'port_concrete_apron') {
                cCtx.fillStyle = 'rgba(232, 184, 38, 0.85)';
                cCtx.fillRect(0, size - Math.max(6, Math.floor(size * 0.03)), size, Math.max(6, Math.floor(size * 0.03)));
            }
        } else if (kind === 'helipad_deck') {
            cCtx.fillStyle = '#626973';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#cfcfcf';
            rCtx.fillRect(0, 0, size, size);

            const cx = size * 0.5;
            const cy = size * 0.5;
            const outerR = size * 0.42;
            cCtx.strokeStyle = '#eab328';
            cCtx.lineWidth = Math.max(6, Math.floor(size * 0.035));
            cCtx.beginPath();
            cCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
            cCtx.stroke();

            cCtx.fillStyle = '#f0f4f8';
            const barW = size * 0.06;
            const hHeight = size * 0.34;
            const hSpan = size * 0.22;
            cCtx.fillRect(cx - hSpan * 0.5 - barW * 0.5, cy - hHeight * 0.5, barW, hHeight);
            cCtx.fillRect(cx + hSpan * 0.5 - barW * 0.5, cy - hHeight * 0.5, barW, hHeight);
            cCtx.fillRect(cx - hSpan * 0.5, cy - barW * 0.5, hSpan, barW);
        } else if (kind === 'shopfront_shutter') {
            const topSplit = Math.floor(size * 0.22);
            cCtx.fillStyle = '#2d3742';
            cCtx.fillRect(0, 0, size, topSplit);

            const slatStep = Math.max(4, Math.floor(size / 48));
            for (let y = topSplit; y < size; y = y + slatStep) {
                const v = (Math.floor(y / slatStep) % 2 === 0) ? 185 : 148;
                cCtx.fillStyle = 'rgb(' + v + ',' + (v + 3) + ',' + (v + 7) + ')';
                cCtx.fillRect(0, y, size, slatStep);
                bCtx.fillStyle = (Math.floor(y / slatStep) % 2 === 0) ? '#c8c8c8' : '#4a4a4a';
                bCtx.fillRect(0, y, size, slatStep);
            }
            rCtx.fillStyle = '#7c7c7c';
            rCtx.fillRect(0, topSplit, size, size - topSplit);
        } else if (kind === 'stair_tread_nonslip' || kind === 'ramp_grooved_concrete') {
            cCtx.fillStyle = '#8b929a';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#c4c4c4';
            rCtx.fillRect(0, 0, size, size);

            const grooveStep = Math.max(8, Math.floor(size / 24));
            for (let y = 0; y < size; y = y + grooveStep) {
                cCtx.fillStyle = 'rgba(34, 38, 44, 0.45)';
                cCtx.fillRect(0, y, size, 2);
                bCtx.fillStyle = '#282828';
                bCtx.fillRect(0, y, size, 3);
            }
            if (kind === 'stair_tread_nonslip') {
                cCtx.fillStyle = '#e5b228';
                cCtx.fillRect(0, size - Math.max(6, Math.floor(size * 0.05)), size, Math.max(6, Math.floor(size * 0.05)));
            }
        } else if (kind === 'granite_planter') {
            cCtx.fillStyle = '#7c828a';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#9e9e9e';
            rCtx.fillRect(0, 0, size, size);
            const grains = Math.floor(size * size * 0.16);
            for (let i = 0; i < grains; i = i + 1) {
                const gx = Math.floor(rand() * size);
                const gy = Math.floor(rand() * size);
                const v = rand() > 0.5 ? 225 : 42;
                cCtx.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.45)';
                cCtx.fillRect(gx, gy, 2, 2);
            }
        } else if (kind === 'roof_membrane') {
            cCtx.fillStyle = '#8d939b';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#e0e0e0';
            rCtx.fillRect(0, 0, size, size);
            const stripW = Math.floor(size / 4);
            for (let x = 0; x < size; x = x + stripW) {
                cCtx.fillStyle = 'rgba(36, 40, 46, 0.5)';
                cCtx.fillRect(x, 0, 3, size);
                bCtx.fillStyle = '#303030';
                bCtx.fillRect(x, 0, 3, size);
            }
        } else if (kind === 'blast_wall_precast') {
            cCtx.fillStyle = '#8b929b';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#dcdcdc';
            rCtx.fillRect(0, 0, size, size);

            const panelW = size / 2;
            for (let p = 0; p < 2; p = p + 1) {
                const px = p * panelW;
                cCtx.strokeStyle = '#242930';
                cCtx.lineWidth = 4;
                cCtx.strokeRect(px + 2, 2, panelW - 4, size - 4);
                bCtx.strokeStyle = '#181818';
                bCtx.lineWidth = 5;
                bCtx.strokeRect(px + 2, 2, panelW - 4, size - 4);

                const ribX = px + panelW * 0.5 - panelW * 0.12;
                cCtx.fillStyle = 'rgba(48, 54, 62, 0.35)';
                cCtx.fillRect(ribX, size * 0.1, panelW * 0.24, size * 0.8);
                bCtx.fillStyle = '#c8c8c8';
                bCtx.fillRect(ribX, size * 0.1, panelW * 0.24, size * 0.8);
            }
        } else if (kind === 'medical_tent_cloth') {
            cCtx.fillStyle = '#e4e8e2';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#e8e8e8';
            rCtx.fillRect(0, 0, size, size);

            const cx = size * 0.5;
            const cy = size * 0.5;
            const arm = size * 0.28;
            const thick = size * 0.09;
            cCtx.fillStyle = '#b82828';
            cCtx.fillRect(cx - thick * 0.5, cy - arm * 0.5, thick, arm);
            cCtx.fillRect(cx - arm * 0.5, cy - thick * 0.5, arm, thick);
        } else if (kind === 'sandbag') {
            cCtx.fillStyle = '#cbbca4';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#ebebeb';
            rCtx.fillRect(0, 0, size, size);

            const weaveStep = Math.max(4, Math.floor(size / 64));
            for (let y = 0; y < size; y = y + weaveStep) {
                for (let x = 0; x < size; x = x + weaveStep) {
                    const checker = ((x + y) / weaveStep) % 2 === 0;
                    const shade = checker ? 210 : 178;
                    cCtx.fillStyle = 'rgb(' + shade + ',' + Math.floor(shade * 0.94) + ',' + Math.floor(shade * 0.84) + ')';
                    cCtx.fillRect(x, y, weaveStep, weaveStep);

                    const bVal = checker ? 156 : 102;
                    bCtx.fillStyle = 'rgb(' + bVal + ',' + bVal + ',' + bVal + ')';
                    bCtx.fillRect(x, y, weaveStep, weaveStep);
                }
            }

            const rows = 4;
            const rowH = size / rows;
            for (let r = 0; r < rows; r = r + 1) {
                const y0 = r * rowH;
                cCtx.fillStyle = 'rgba(48, 40, 30, 0.55)';
                cCtx.fillRect(0, y0, size, 3);
                bCtx.fillStyle = '#242424';
                bCtx.fillRect(0, y0, size, 4);

                const offset = (r % 2) * (size * 0.25);
                for (let c = 0; c < 2; c = c + 1) {
                    const sx = (offset + c * size * 0.5) % size;
                    cCtx.fillStyle = 'rgba(48, 40, 30, 0.45)';
                    cCtx.fillRect(sx, y0, 3, rowH);
                    bCtx.fillStyle = '#2a2a2a';
                    bCtx.fillRect(sx, y0, 3, rowH);
                }
            }
        } else if (kind === 'terrain_hill') {
            cCtx.fillStyle = '#9aa192';
            cCtx.fillRect(0, 0, size, size);
            rCtx.fillStyle = '#f0f0f0';
            rCtx.fillRect(0, 0, size, size);

            for (let p = 0; p < 36; p = p + 1) {
                const px = rand() * size;
                const py = rand() * size;
                const prad = 14 + rand() * (size * 0.14);
                const isGravel = rand() > 0.55;
                cCtx.fillStyle = isGravel ? 'rgba(130, 134, 128, 0.35)' : 'rgba(104, 118, 92, 0.35)';
                cCtx.beginPath();
                cCtx.arc(px, py, prad, 0, Math.PI * 2);
                cCtx.fill();
            }

            const dots = Math.floor(size * size * 0.11);
            for (let i = 0; i < dots; i = i + 1) {
                const x = rand() * size;
                const y = rand() * size;
                const rad = 1 + rand() * 3;
                const shade = 120 + Math.floor(rand() * 95);
                cCtx.fillStyle = 'rgba(' + shade + ',' + (shade + 4) + ',' + (shade - 6) + ',0.36)';
                cCtx.beginPath();
                cCtx.arc(x, y, rad, 0, Math.PI * 2);
                cCtx.fill();

                const bShade = 65 + Math.floor(rand() * 130);
                bCtx.fillStyle = 'rgba(' + bShade + ',' + bShade + ',' + bShade + ',0.5)';
                bCtx.beginPath();
                bCtx.arc(x, y, rad, 0, Math.PI * 2);
                bCtx.fill();
            }
        } else if (kind === 'hazard') {
            rCtx.fillStyle = '#686868';
            rCtx.fillRect(0, 0, size, size);

            const bandTop = Math.floor(size * 0.38);
            const bandHeight = Math.floor(size * 0.24);
            cCtx.fillStyle = '#ffd026';
            cCtx.fillRect(0, bandTop, size, bandHeight);

            cCtx.save();
            cCtx.beginPath();
            cCtx.rect(0, bandTop, size, bandHeight);
            cCtx.clip();
            cCtx.fillStyle = '#181a1c';
            const stripeStep = Math.max(16, Math.floor(size / 16));
            for (let x = -size; x < size * 2; x = x + stripeStep * 2) {
                cCtx.beginPath();
                cCtx.moveTo(x, bandTop);
                cCtx.lineTo(x + stripeStep, bandTop);
                cCtx.lineTo(x + stripeStep - bandHeight, bandTop + bandHeight);
                cCtx.lineTo(x - bandHeight, bandTop + bandHeight);
                cCtx.closePath();
                cCtx.fill();
            }
            cCtx.restore();

            bCtx.fillStyle = '#a8a8a8';
            bCtx.fillRect(0, bandTop, size, bandHeight);
        } else if (kind === 'wood') {
            const plankCount = 6;
            const plankH = size / plankCount;
            for (let p = 0; p < plankCount; p = p + 1) {
                const y0 = p * plankH;
                const tone = 195 + Math.floor((rand() - 0.5) * 45);
                cCtx.fillStyle = 'rgb(' + tone + ',' + Math.floor(tone * 0.92) + ',' + Math.floor(tone * 0.82) + ')';
                cCtx.fillRect(0, y0, size, plankH);

                for (let w = 0; w < 14; w = w + 1) {
                    const wy = y0 + rand() * plankH;
                    cCtx.strokeStyle = 'rgba(65, 42, 22, 0.22)';
                    cCtx.lineWidth = 1;
                    cCtx.beginPath();
                    cCtx.moveTo(0, wy);
                    cCtx.bezierCurveTo(
                        size * 0.33, wy + (rand() - 0.5) * 8,
                        size * 0.66, wy + (rand() - 0.5) * 8,
                        size, wy
                    );
                    cCtx.stroke();

                    bCtx.strokeStyle = 'rgba(55, 55, 55, 0.45)';
                    bCtx.beginPath();
                    bCtx.moveTo(0, wy);
                    bCtx.lineTo(size, wy);
                    bCtx.stroke();
                }

                cCtx.fillStyle = 'rgba(28, 18, 10, 0.65)';
                cCtx.fillRect(0, y0, size, 2);
                bCtx.fillStyle = '#181818';
                bCtx.fillRect(0, y0, size, 3);
            }
        } else if (kind === 'dirt') {
            rCtx.fillStyle = '#ececec';
            rCtx.fillRect(0, 0, size, size);

            const dots = Math.floor(size * size * 0.1);
            for (let i = 0; i < dots; i = i + 1) {
                const x = rand() * size;
                const y = rand() * size;
                const rad = 1 + rand() * 3.5;
                const shade = 140 + Math.floor(rand() * 90);
                cCtx.fillStyle = 'rgba(' + shade + ',' + Math.floor(shade * 0.92) + ',' + Math.floor(shade * 0.8) + ',0.38)';
                cCtx.beginPath();
                cCtx.arc(x, y, rad, 0, Math.PI * 2);
                cCtx.fill();

                const bShade = 60 + Math.floor(rand() * 135);
                bCtx.fillStyle = 'rgba(' + bShade + ',' + bShade + ',' + bShade + ',0.5)';
                bCtx.beginPath();
                bCtx.arc(x, y, rad, 0, Math.PI * 2);
                bCtx.fill();
            }
        } else if (kind === 'camo') {
            rCtx.fillStyle = '#dcdcdc';
            rCtx.fillRect(0, 0, size, size);

            const patchColors = [
                'rgba(45, 54, 42, 0.55)',
                'rgba(92, 104, 82, 0.5)',
                'rgba(68, 62, 50, 0.45)'
            ];
            for (let i = 0; i < 28; i = i + 1) {
                cCtx.fillStyle = patchColors[i % patchColors.length];
                const px = rand() * size;
                const py = rand() * size;
                const pw = 24 + rand() * 64;
                const ph = 18 + rand() * 48;
                cCtx.beginPath();
                cCtx.ellipse(px, py, pw * 0.5, ph * 0.5, rand() * Math.PI, 0, Math.PI * 2);
                cCtx.fill();
            }
        }

        const mapTex = new THREE.CanvasTexture(colorCanvas);
        mapTex.wrapS = THREE.RepeatWrapping;
        mapTex.wrapT = THREE.RepeatWrapping;
        if (THREE.SRGBColorSpace) {
            mapTex.colorSpace = THREE.SRGBColorSpace;
        } else {
            mapTex.encoding = THREE.sRGBEncoding;
        }
        mapTex.anisotropy = 4;
        mapTex.needsUpdate = true;

        const roughTex = new THREE.CanvasTexture(roughCanvas);
        roughTex.wrapS = THREE.RepeatWrapping;
        roughTex.wrapT = THREE.RepeatWrapping;
        roughTex.needsUpdate = true;

        const bumpTex = new THREE.CanvasTexture(bumpCanvas);
        bumpTex.wrapS = THREE.RepeatWrapping;
        bumpTex.wrapT = THREE.RepeatWrapping;
        bumpTex.needsUpdate = true;

        return {
            map: mapTex,
            roughnessMap: roughTex,
            bumpMap: bumpTex
        };
    }

    function generateDecalTexture(type, size) {
        const THREE = global.THREE;
        const px = size || 128;
        const canvas = createCanvas(px);
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, px, px);

        const cx = px * 0.5;
        const cy = px * 0.5;

        if (type === 'scorched') {
            const grad = ctx.createRadialGradient(cx, cy, px * 0.04, cx, cy, px * 0.48);
            grad.addColorStop(0, 'rgba(12, 12, 14, 0.92)');
            grad.addColorStop(0.45, 'rgba(28, 22, 18, 0.65)');
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cx, cy, px * 0.48, 0, Math.PI * 2);
            ctx.fill();
        } else {
            const outerGrad = ctx.createRadialGradient(cx, cy, px * 0.06, cx, cy, px * 0.42);
            outerGrad.addColorStop(0, 'rgba(15, 15, 16, 0.95)');
            outerGrad.addColorStop(0.32, 'rgba(35, 35, 38, 0.72)');
            outerGrad.addColorStop(1, 'rgba(35, 35, 38, 0)');
            ctx.fillStyle = outerGrad;
            ctx.beginPath();
            ctx.arc(cx, cy, px * 0.42, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#080809';
            ctx.beginPath();
            ctx.arc(cx, cy, px * 0.11, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = 'rgba(15, 15, 16, 0.75)';
            ctx.lineWidth = Math.max(1, px * 0.012);
            for (let i = 0; i < 8; i = i + 1) {
                const ang = (i / 8) * Math.PI * 2 + 0.2;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(ang) * px * 0.1, cy + Math.sin(ang) * px * 0.1);
                ctx.lineTo(cx + Math.cos(ang) * px * 0.36, cy + Math.sin(ang) * px * 0.36);
                ctx.stroke();
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        } else {
            tex.encoding = THREE.sRGBEncoding;
        }
        tex.needsUpdate = true;
        return tex;
    }

    class PBRTextureFactory {
        constructor() {
            this.initialized = false;
            this.resolution = TEXTURE_RESOLUTIONS.high;
            this._mapSetCache = new Map();
            this._materialCache = new Map();
            this._decalMaterialCache = new Map();
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            const quality = opts.quality || (GameState && GameState.get('settings.graphicsQuality', 'high')) || 'high';
            this.resolution = TEXTURE_RESOLUTIONS[quality] || TEXTURE_RESOLUTIONS.high;

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }
            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events.SETTINGS_CHANGED) {
                return;
            }
            this._unsubscribers.push(
                EventBus.on(Events.SETTINGS_CHANGED, (payload) => {
                    if (payload && typeof payload.graphicsQuality === 'string') {
                        const nextRes = TEXTURE_RESOLUTIONS[payload.graphicsQuality] || TEXTURE_RESOLUTIONS.high;
                        if (nextRes !== this.resolution) {
                            this.resolution = nextRes;
                            this.clearCache(false);
                        }
                    }
                })
            );
        }

        getArchitectConstraints() {
            return ARCHITECT_CONSTRAINTS;
        }

        getZonePalette(zoneId) {
            return ZONE_PBR_PALETTES[zoneId] || ZONE_PBR_PALETTES.commercial_residential;
        }

        getMaterialForZone(zoneId, role, customOpts) {
            const palette = this.getZonePalette(zoneId);
            const presetName = (palette && palette[role]) || role || 'concrete';
            if (customOpts) {
                return this.getMaterial(Object.assign({ preset: presetName }, customOpts));
            }
            return this.getMaterial(presetName);
        }

        getTextureSet(kind, repeatX, repeatY) {
            const key = kind + '_' + this.resolution;
            let baseSet = this._mapSetCache.get(key);
            if (!baseSet) {
                const seed = this._computeKindSeed(kind);
                baseSet = generatePBRMaps(kind, this.resolution, seed);
                this._mapSetCache.set(key, baseSet);
            }

            const rx = typeof repeatX === 'number' && repeatX > 0 ? repeatX : 1;
            const ry = typeof repeatY === 'number' && repeatY > 0 ? repeatY : 1;

            if (rx === 1 && ry === 1) {
                return baseSet;
            }

            const cloneKey = key + '_r' + rx + 'x' + ry;
            let clonedSet = this._mapSetCache.get(cloneKey);
            if (!clonedSet) {
                const mapClone = baseSet.map.clone();
                mapClone.repeat.set(rx, ry);
                mapClone.needsUpdate = true;

                const roughClone = baseSet.roughnessMap.clone();
                roughClone.repeat.set(rx, ry);
                roughClone.needsUpdate = true;

                const bumpClone = baseSet.bumpMap.clone();
                bumpClone.repeat.set(rx, ry);
                bumpClone.needsUpdate = true;

                clonedSet = {
                    map: mapClone,
                    roughnessMap: roughClone,
                    bumpMap: bumpClone
                };
                this._mapSetCache.set(cloneKey, clonedSet);
            }
            return clonedSet;
        }

        _computeKindSeed(kind) {
            let sum = 9001;
            const str = String(kind || 'concrete');
            for (let i = 0; i < str.length; i = i + 1) {
                sum = (sum * 31 + str.charCodeAt(i)) >>> 0;
            }
            return sum;
        }

        getMaterial(presetOrOptions) {
            const THREE = global.THREE;
            let opts;

            if (typeof presetOrOptions === 'string') {
                const preset = MATERIAL_PRESETS[presetOrOptions] || MATERIAL_PRESETS.concrete;
                opts = {
                    cacheKey: 'preset_' + presetOrOptions + '_' + this.resolution,
                    kind: preset.kind,
                    color: preset.colorHex,
                    roughness: preset.roughness,
                    metalness: preset.metalness,
                    bumpScale: preset.bumpScale,
                    repeatX: preset.repeat.x,
                    repeatY: preset.repeat.y,
                    side: THREE.FrontSide
                };
            } else {
                const raw = presetOrOptions || {};
                const basePreset = MATERIAL_PRESETS[raw.preset] || MATERIAL_PRESETS.concrete;
                const rx = typeof raw.repeatX === 'number' ? raw.repeatX : basePreset.repeat.x;
                const ry = typeof raw.repeatY === 'number' ? raw.repeatY : basePreset.repeat.y;
                const kind = raw.kind || basePreset.kind;
                const color = raw.color !== undefined ? raw.color : basePreset.colorHex;
                const roughness = typeof raw.roughness === 'number' ? raw.roughness : basePreset.roughness;
                const metalness = typeof raw.metalness === 'number' ? raw.metalness : basePreset.metalness;
                const bumpScale = typeof raw.bumpScale === 'number' ? raw.bumpScale : basePreset.bumpScale;

                opts = {
                    cacheKey:
                        raw.cacheKey ||
                        ('custom_' + kind + '_' + color + '_' + roughness + '_' + metalness + '_' + rx + 'x' + ry + '_' + this.resolution),
                    kind: kind,
                    color: color,
                    roughness: roughness,
                    metalness: metalness,
                    bumpScale: bumpScale,
                    repeatX: rx,
                    repeatY: ry,
                    side: raw.side || THREE.FrontSide
                };
            }

            if (this._materialCache.has(opts.cacheKey)) {
                return this._materialCache.get(opts.cacheKey);
            }

            const texSet = this.getTextureSet(opts.kind, opts.repeatX, opts.repeatY);
            const material = new THREE.MeshStandardMaterial({
                color: opts.color,
                map: texSet.map,
                roughnessMap: texSet.roughnessMap,
                bumpMap: texSet.bumpMap,
                bumpScale: opts.bumpScale,
                roughness: opts.roughness,
                metalness: opts.metalness,
                side: opts.side || THREE.FrontSide
            });

            this._materialCache.set(opts.cacheKey, material);
            return material;
        }

        getDecalMaterial(decalType) {
            const THREE = global.THREE;
            const kind = decalType === 'scorched' ? 'scorched' : 'bullet';
            if (this._decalMaterialCache.has(kind)) {
                return this._decalMaterialCache.get(kind);
            }

            const tex = generateDecalTexture(kind, 128);
            const mat = new THREE.MeshBasicMaterial({
                map: tex,
                transparent: true,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2
            });

            this._decalMaterialCache.set(kind, mat);
            return mat;
        }

        clearCache(disposeGpu) {
            if (disposeGpu) {
                this._materialCache.forEach(function (mat) {
                    if (mat && typeof mat.dispose === 'function') {
                        mat.dispose();
                    }
                });
                this._decalMaterialCache.forEach(function (mat) {
                    if (mat && typeof mat.dispose === 'function') {
                        mat.dispose();
                    }
                });
                this._mapSetCache.forEach(function (set) {
                    if (!set) return;
                    if (set.map && set.map.dispose) set.map.dispose();
                    if (set.roughnessMap && set.roughnessMap.dispose) set.roughnessMap.dispose();
                    if (set.bumpMap && set.bumpMap.dispose) set.bumpMap.dispose();
                });
            }
            this._materialCache.clear();
            this._decalMaterialCache.clear();
            this._mapSetCache.clear();
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clearCache(true);
            this.initialized = false;
        }
    }

    const textureFactoryInstance = new PBRTextureFactory();

    const moduleExport = {
        PBRTextureFactoryClass: PBRTextureFactory,
        instance: textureFactoryInstance,
        MATERIAL_PRESETS: MATERIAL_PRESETS,
        TEXTURE_RESOLUTIONS: TEXTURE_RESOLUTIONS,
        ARCHITECT_CONSTRAINTS: ARCHITECT_CONSTRAINTS,
        ZONE_PBR_PALETTES: ZONE_PBR_PALETTES
    };

    TacticalWarfare.PBRTextureFactory = textureFactoryInstance;
    TacticalWarfare.registerModule('07_pbr_texture_factory', moduleExport);
})(window);