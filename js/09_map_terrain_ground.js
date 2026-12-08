(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('09_map_terrain_ground.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const ARCHITECT_CONSTRAINTS = Object.freeze({
        blockSize: 100.0,
        gridCount: 20,
        roadWidth: 12.0,
        sidewalkWidth: 4.0,
        buildableSize: 68.0,
        moduleSize: 4.0,
        structuralCells: 17,
        wallThickness: 0.4,
        columnSize: 0.6,
        floorHeight: 3.6,
        shopFloorHeight: 4.2,
        coreCells: 2,
        coreSize: 8.0,
        stairStepRise: 0.2,
        stairStepRun: 0.3,
        doorWidth: 1.2,
        doorHeight: 2.2,
        windowSillY: 1.0,
        windowWidth: 2.4,
        windowHeight: 1.8,
        parapetHeight: 1.2,
        glassRailHeight: 1.1,
        balconyDepth: 1.2,
        mixedInnerAlleyWidth: 8.0,
        setbackIntervalFloors: 3,
        garageRampAngleDeg: 15.0,
        containerLength: 12.0,
        containerWidth: 2.4,
        containerHeight: 2.6,
        containerAisleWidth: 3.2,
        containerMaxStack: 4,
        gantryRailGauge: 24.0,
        warehouseWidth: 60.0,
        warehouseDepth: 40.0,
        viaductHeight: 10.8,
        viaductWidth: 16.0,
        viaductBarrierHeight: 1.1,
        viaductPierSpacing: 32.0,
        viaductRampSpacing: 300.0,
        perimeterWallHeight: 14.4
    });

    const DISTRICT_TYPES = Object.freeze({
        CORE_LANDMARK: 'core_skyline_landmark',
        FINANCIAL_CBD: 'skyscraper_financial_cbd',
        MIXED_COMMERCIAL: 'high_density_mixed_use',
        TECH_TERRACED: 'modern_tech_terraced_park',
        CONTAINER_PORT: 'coastal_container_port',
        VIADUCT_CORRIDOR: 'urban_viaduct_corridor',
        CIVIC_PLAZA: 'civic_center_plaza'
    });

    const LANDMARK_SPECS = Object.freeze({
        centerX: 0.0,
        centerZ: 0.0,
        footprintSize: 200.0,
        atriumOuterRadius: 72.0,
        atriumInnerRadius: 32.0,
        atriumSunkenY: -1.8,
        mallFloors: 3,
        mallHeight: 10.8,
        diagonalTrussCount: 16,
        towerHeight: 180.0,
        towerFloors: 50,
        skybridgeHeights: Object.freeze([54.0, 108.0, 151.2])
    });

    const TERRAIN_CONFIG = Object.freeze({
        worldSize: 2000.0,
        worldHalfSize: 1000.0,
        heightmapCols: 251,
        heightmapRows: 251,
        heightmapCellSize: 8.0,
        gridCount: 20,
        blockSize: 100.0,

        westHillMinX: -1000.0,
        westHillMaxX: -700.0,
        portZoneMaxX: -400.0,
        centralHubMinX: -400.0,
        centralHubMaxX: 400.0,
        eastUrbanMinX: 400.0,
        eastUrbanMaxX: 1000.0,
        coastWaterEdgeX: -984.0,

        viaductAxisCoords: Object.freeze([-500.0, 500.0]),
        viaductDeckY: 10.8,
        viaductHalfWidth: 8.0,
        viaductRampLength: 72.0,

        tunnelFloorY: -5.6,
        tunnelCeilingY: -1.2,
        tunnelClearHeight: 4.4,
        tunnelInnerHalfWidth: 3.8,
        tunnelWallThickness: 1.2,
        tunnelRampLength: 18.0,

        rangeHalfWidth: 11.2,
        rangeFrontZ: 17.5,
        rangeBackZ: -43.5,

        legacyPlayHalfSize: 38.0,
        legacyGroundHalfSize: 120.0,
        legacyGridSegments: 72
    });

    const WEST_TUNNEL_LAYOUT = Object.freeze({
        transverseZ: Object.freeze([-450.0, 0.0, 450.0]),
        transverseMinX: -970.0,
        transverseMaxX: -730.0,
        spineX: -850.0,
        spineMinZ: -480.0,
        spineMaxZ: 480.0
    });

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function snapToModule(val, moduleStep) {
        const step = moduleStep || ARCHITECT_CONSTRAINTS.moduleSize;
        return Math.round(val / step) * step;
    }

    function classifyGridCell(gx, gz) {
        const cx = clamp(Math.floor(gx), 0, 19);
        const cz = clamp(Math.floor(gz), 0, 19);

        if ((cx === 9 || cx === 10) && (cz === 9 || cz === 10)) {
            return DISTRICT_TYPES.CORE_LANDMARK;
        }

        const isViaductX = cx === 4 || cx === 5 || cx === 14 || cx === 15;
        const isViaductZ = cz === 4 || cz === 5 || cz === 14 || cz === 15;
        if (isViaductX && isViaductZ) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((cx === 9 || cx === 10) && (cz === 6 || cz === 13)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((cz === 9 || cz === 10) && (cx === 6 || cx === 13)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }

        if (cx <= 5) {
            return DISTRICT_TYPES.CONTAINER_PORT;
        }

        if (cx >= 7 && cx <= 12 && cz >= 7 && cz <= 12) {
            return DISTRICT_TYPES.FINANCIAL_CBD;
        }

        if (cz <= 6 && cx >= 6) {
            return DISTRICT_TYPES.TECH_TERRACED;
        }

        return DISTRICT_TYPES.MIXED_COMMERCIAL;
    }

    function getBlockMetadata(gx, gz) {
        const cx = clamp(Math.floor(gx), 0, 19);
        const cz = clamp(Math.floor(gz), 0, 19);
        const minX = -TERRAIN_CONFIG.worldHalfSize + cx * ARCHITECT_CONSTRAINTS.blockSize;
        const minZ = -TERRAIN_CONFIG.worldHalfSize + cz * ARCHITECT_CONSTRAINTS.blockSize;
        const maxX = minX + ARCHITECT_CONSTRAINTS.blockSize;
        const maxZ = minZ + ARCHITECT_CONSTRAINTS.blockSize;
        const inset = ARCHITECT_CONSTRAINTS.roadWidth * 0.5 + ARCHITECT_CONSTRAINTS.sidewalkWidth;
        const district = classifyGridCell(cx, cz);

        return {
            gx: cx,
            gz: cz,
            mapX0: cx * 100.0,
            mapZ0: cz * 100.0,
            minX: minX,
            maxX: maxX,
            minZ: minZ,
            maxZ: maxZ,
            centerX: (minX + maxX) * 0.5,
            centerZ: (minZ + maxZ) * 0.5,
            buildMinX: minX + inset,
            buildMaxX: maxX - inset,
            buildMinZ: minZ + inset,
            buildMaxZ: maxZ - inset,
            buildableSize: ARCHITECT_CONSTRAINTS.buildableSize,
            structuralCells: ARCHITECT_CONSTRAINTS.structuralCells,
            district: district,
            isPerimeterBlock: cx === 0 || cx === 19 || cz === 0 || cz === 19,
            hasViaduct: cx === 4 || cx === 5 || cx === 14 || cx === 15 || cz === 4 || cz === 5 || cz === 14 || cz === 15
        };
    }

    function evaluateTunnelPortalAndShaft(x, z) {
        const halfWidth = TERRAIN_CONFIG.tunnelInnerHalfWidth;
        const wallOut = halfWidth + TERRAIN_CONFIG.tunnelWallThickness;
        const rampLength = TERRAIN_CONFIG.tunnelRampLength;
        const floorY = TERRAIN_CONFIG.tunnelFloorY;

        const transverseZ = WEST_TUNNEL_LAYOUT.transverseZ;
        const transverseMinX = WEST_TUNNEL_LAYOUT.transverseMinX;
        const transverseMaxX = WEST_TUNNEL_LAYOUT.transverseMaxX;
        const spineX = WEST_TUNNEL_LAYOUT.spineX;
        const spineMinZ = WEST_TUNNEL_LAYOUT.spineMinZ;
        const spineMaxZ = WEST_TUNNEL_LAYOUT.spineMaxZ;

        for (let i = 0; i < transverseZ.length; i += 1) {
            const tunnelZ = transverseZ[i];
            if (Math.abs(z - tunnelZ) <= halfWidth && x >= transverseMinX && x <= transverseMaxX) {
                return { kind: 'shaft', floorY: floorY, ceilingY: TERRAIN_CONFIG.tunnelCeilingY };
            }
        }

        if (Math.abs(x - spineX) <= halfWidth && z >= spineMinZ && z <= spineMaxZ) {
            return { kind: 'shaft', floorY: floorY, ceilingY: TERRAIN_CONFIG.tunnelCeilingY };
        }

        for (let i = 0; i < transverseZ.length; i += 1) {
            const tunnelZ = transverseZ[i];
            if (Math.abs(z - tunnelZ) > wallOut + 1.0) continue;

            if (x > transverseMaxX && x <= transverseMaxX + rampLength) {
                const t = clamp((x - transverseMaxX) / rampLength, 0, 1);
                return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
            }
            if (x < transverseMinX && x >= transverseMinX - rampLength) {
                const t = clamp((transverseMinX - x) / rampLength, 0, 1);
                return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
            }
        }

        if (z < spineMinZ && z >= spineMinZ - rampLength && Math.abs(x - spineX) <= wallOut + 1.0) {
            const t = clamp((spineMinZ - z) / rampLength, 0, 1);
            return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
        }

        if (z > spineMaxZ && z <= spineMaxZ + rampLength && Math.abs(x - spineX) <= wallOut + 1.0) {
            const t = clamp((z - spineMaxZ) / rampLength, 0, 1);
            return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
        }

        for (let i = 0; i < transverseZ.length; i += 1) {
            const tunnelZ = transverseZ[i];
            if (x >= transverseMinX - 4.0 && x <= transverseMaxX + 4.0 && Math.abs(z - tunnelZ) <= wallOut + 6.0) {
                return { kind: 'overpass', minSurfaceY: 2.6 };
            }
        }

        if (z >= spineMinZ - 4.0 && z <= spineMaxZ + 4.0 && Math.abs(x - spineX) <= wallOut + 6.0) {
            return { kind: 'overpass', minSurfaceY: 2.6 };
        }

        return null;
    }

    function evaluateViaductElevation(x, currentY, z) {
        const deckY = TERRAIN_CONFIG.viaductDeckY;
        const halfW = TERRAIN_CONFIG.viaductHalfWidth;
        const rampStep = ARCHITECT_CONSTRAINTS.viaductRampSpacing;
        const rampLen = TERRAIN_CONFIG.viaductRampLength;

        const onNsDeck = (Math.abs(x + 500.0) <= halfW || Math.abs(x - 500.0) <= halfW) && Math.abs(z) <= 984.0;
        const onEwDeck = (Math.abs(z + 500.0) <= halfW || Math.abs(z - 500.0) <= halfW) && Math.abs(x) <= 984.0;

        if ((onNsDeck || onEwDeck) && typeof currentY === 'number' && currentY >= deckY - 1.6) {
            return deckY;
        }

        const rampAnchors = [-600.0, -300.0, 0.0, 300.0, 600.0];
        for (let a = 0; a < TERRAIN_CONFIG.viaductAxisCoords.length; a += 1) {
            const vx = TERRAIN_CONFIG.viaductAxisCoords[a];
            const rampX = vx + halfW + 2.4;
            if (Math.abs(x - rampX) <= 2.4) {
                for (let r = 0; r < rampAnchors.length; r += 1) {
                    const rz = rampAnchors[r];
                    if (z >= rz && z <= rz + rampLen) {
                        const t = clamp((z - rz) / rampLen, 0, 1);
                        const slopeY = t * deckY;
                        if (typeof currentY === 'number' && Math.abs(currentY - slopeY) <= 1.8) {
                            return slopeY;
                        }
                    }
                }
            }

            const vz = TERRAIN_CONFIG.viaductAxisCoords[a];
            const rampZ = vz + halfW + 2.4;
            if (Math.abs(z - rampZ) <= 2.4) {
                for (let r = 0; r < rampAnchors.length; r += 1) {
                    const rx = rampAnchors[r];
                    if (x >= rx && x <= rx + rampLen) {
                        const t = clamp((x - rx) / rampLen, 0, 1);
                        const slopeY = t * deckY;
                        if (typeof currentY === 'number' && Math.abs(currentY - slopeY) <= 1.8) {
                            return slopeY;
                        }
                    }
                }
            }
        }

        void rampStep;
        return null;
    }

    function evaluateDistrictPlazaElevation(x, currentY, z) {
        const ax = Math.abs(x);
        const az = Math.abs(z);
        if (ax <= 100.0 && az <= 100.0) {
            const octDist = Math.max(ax, az, (ax + az) * 0.70710678);
            if (octDist <= LANDMARK_SPECS.atriumInnerRadius) {
                if (typeof currentY === 'number' && currentY <= 0.4) {
                    return LANDMARK_SPECS.atriumSunkenY;
                }
            } else if (octDist <= LANDMARK_SPECS.atriumInnerRadius + 6.0) {
                if (typeof currentY === 'number' && currentY <= 0.4) {
                    const t = clamp((octDist - LANDMARK_SPECS.atriumInnerRadius) / 6.0, 0, 1);
                    return lerp(LANDMARK_SPECS.atriumSunkenY, 0.0, t);
                }
            }
            return 0.0;
        }

        const gx = Math.floor((x + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
        const gz = Math.floor((z + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
        if (gx >= 0 && gx < 20 && gz >= 0 && gz < 20) {
            const district = classifyGridCell(gx, gz);
            if (district === DISTRICT_TYPES.TECH_TERRACED) {
                const localX = x - (-TERRAIN_CONFIG.worldHalfSize + gx * 100.0 + 50.0);
                const localZ = z - (-TERRAIN_CONFIG.worldHalfSize + gz * 100.0 + 50.0);
                if (Math.abs(localX) <= 10.0 && Math.abs(localZ) <= 10.0) {
                    if (typeof currentY === 'number' && currentY <= 0.3) {
                        return -1.8;
                    }
                }
                if (Math.abs(localX + 14.0) <= 2.4 && localZ >= -16.0 && localZ <= -8.0) {
                    const tan15 = 0.26794919;
                    const rampDrop = clamp((localZ + 16.0) * tan15, 0, 2.2);
                    if (typeof currentY === 'number' && currentY <= 0.3) {
                        return -rampDrop;
                    }
                }
            }
        }

        return null;
    }

    function computeWarzone2000SurfaceHeight(x, z) {
        if (x < TERRAIN_CONFIG.westHillMinX || x > TERRAIN_CONFIG.westHillMaxX) {
            return 0.0;
        }

        const gridZ = Math.floor((z + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
        const isPortWharfBlock = (gridZ % 2 === 0) && x > -880.0;
        if (isPortWharfBlock) {
            return 0.0;
        }

        const edgeBlend = smoothstep(-710.0, -760.0, x) * (1.0 - smoothstep(-955.0, -990.0, x));
        const ridge1 = Math.sin(x * 0.018 + 0.4) * Math.cos(z * 0.012) * 3.8;
        const ridge2 = Math.cos(x * 0.008 + z * 0.009) * 3.2;

        let height = Math.max(0.0, (4.2 + ridge1 + ridge2) * edgeBlend);

        const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
        if (tunnelInfo) {
            if (tunnelInfo.kind === 'portal') return tunnelInfo.floorY;
            if (tunnelInfo.kind === 'overpass') height = Math.max(height, tunnelInfo.minSurfaceY);
        }

        return clamp(height, 0.0, 12.0);
    }

    function computeStreetGroundHeight(x, z) {
        const streetMask = 1 - smoothstep(6.5, 13.5, Math.abs(x));
        const radialDist = Math.sqrt(x * x + z * z);
        const outerBlend = smoothstep(20.0, TERRAIN_CONFIG.legacyPlayHalfSize + 14.0, radialDist);
        const wave = Math.sin(x * 0.14 + 0.5) * Math.cos(z * 0.11 - 0.3) * 0.55;
        const microRubble = Math.sin((x - z) * 0.28) * 0.18;
        return (wave * outerBlend + microRubble * (1 - streetMask * 0.85)) * 1.4;
    }

    function createEpoxyFloorTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#171a1e';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 42; i += 1) {
            const gx = (i * 97 + 23) % size;
            const gy = (i * 131 + 47) % size;
            const radius = 28 + (i % 5) * 18;
            const gradient = ctx.createRadialGradient(gx, gy, 2, gx, gy, radius);
            gradient.addColorStop(0, i % 2 === 0 ? 'rgba(68, 76, 86, 0.11)' : 'rgba(10, 12, 15, 0.14)');
            gradient.addColorStop(1, 'rgba(23, 26, 30, 0)');
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.arc(gx, gy, radius, 0, Math.PI * 2);
            ctx.fill();
        }

        for (let s = 0; s < 900; s += 1) {
            const sx = (s * 73) % size;
            const sy = (s * 149) % size;
            const length = 4 + (s % 16);
            const angle = ((s * 37) % 180) * (Math.PI / 180);
            ctx.strokeStyle = s % 4 === 0 ? 'rgba(165, 175, 188, 0.08)' : 'rgba(8, 10, 12, 0.22)';
            ctx.lineWidth = s % 7 === 0 ? 1.2 : 0.7;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + Math.cos(angle) * length, sy + Math.sin(angle) * length);
            ctx.stroke();
        }

        const texture = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(6, 14);
        disposables.push(texture);
        return texture;
    }

    function createRuinedAsphaltTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#2b2e33';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 2400; i += 1) {
            const x = (i * 67) % size;
            const y = (i * 113) % size;
            ctx.fillStyle = i % 3 === 0 ? 'rgba(120,126,134,0.14)' : 'rgba(14,16,19,0.25)';
            ctx.fillRect(x, y, 2, 2);
        }

        ctx.strokeStyle = 'rgba(12, 14, 16, 0.65)';
        ctx.lineWidth = 2;
        for (let c = 0; c < 18; c += 1) {
            let cx = (c * 59 + 17) % size;
            let cy = (c * 83 + 29) % size;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            for (let k = 0; k < 6; k += 1) {
                cx += (((c + k) * 23) % 28) - 14;
                cy += (((c * 2 + k) * 31) % 26) - 10;
                ctx.lineTo(cx, cy);
            }
            ctx.stroke();
        }

        const texture = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(16, 16);
        disposables.push(texture);
        return texture;
    }

    function createModernCityMasterGroundTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 2048;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const scale = size / TERRAIN_CONFIG.worldSize;
        ctx.fillStyle = '#2c3138';
        ctx.fillRect(0, 0, size, size);

        for (let gz = 0; gz < 20; gz += 1) {
            for (let gx = 0; gx < 20; gx += 1) {
                const district = classifyGridCell(gx, gz);
                const bx = gx * 100 * scale;
                const bz = gz * 100 * scale;
                const bSize = 100 * scale;

                const roadPad = 6 * scale;
                const walkPad = 10 * scale;
                const plotSize = 68 * scale;
                const plotX = gx * 100 * scale + walkPad;
                const plotZ = gz * 100 * scale + walkPad;

                ctx.fillStyle = '#4e545e';
                ctx.fillRect(bx + roadPad, bz + roadPad, bSize - roadPad * 2, bSize - roadPad * 2);

                if (district === DISTRICT_TYPES.CORE_LANDMARK) {
                    ctx.fillStyle = '#5f6874';
                } else if (district === DISTRICT_TYPES.FINANCIAL_CBD) {
                    ctx.fillStyle = '#434b56';
                } else if (district === DISTRICT_TYPES.MIXED_COMMERCIAL) {
                    ctx.fillStyle = '#53575d';
                } else if (district === DISTRICT_TYPES.TECH_TERRACED) {
                    ctx.fillStyle = '#495651';
                } else if (district === DISTRICT_TYPES.CONTAINER_PORT) {
                    ctx.fillStyle = '#484d52';
                } else {
                    ctx.fillStyle = '#60666f';
                }
                ctx.fillRect(plotX, plotZ, plotSize, plotSize);

                if (district === DISTRICT_TYPES.MIXED_COMMERCIAL) {
                    ctx.fillStyle = '#2b3036';
                    const midX = (gx * 100 + 46) * scale;
                    const midZ = (gz * 100 + 46) * scale;
                    const alleyW = 8 * scale;
                    ctx.fillRect(midX, plotZ, alleyW, plotSize);
                    ctx.fillRect(plotX, midZ, plotSize, alleyW);
                }

                if (district === DISTRICT_TYPES.TECH_TERRACED) {
                    ctx.fillStyle = '#36443d';
                    const atriumX = (gx * 100 + 40) * scale;
                    const atriumZ = (gz * 100 + 40) * scale;
                    ctx.fillRect(atriumX, atriumZ, 20 * scale, 20 * scale);
                }

                if (district === DISTRICT_TYPES.CONTAINER_PORT && gx === 0) {
                    ctx.fillStyle = '#183244';
                    ctx.fillRect(0, bz, 16 * scale, bSize);
                    ctx.fillStyle = '#c89b2b';
                    ctx.fillRect(16 * scale, bz, 1.5 * scale, bSize);
                }

                ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
                ctx.lineWidth = 0.6;
                for (let m = 1; m < 17; m += 1) {
                    const offset = m * 4 * scale;
                    ctx.beginPath();
                    ctx.moveTo(plotX + offset, plotZ);
                    ctx.lineTo(plotX + offset, plotZ + plotSize);
                    ctx.moveTo(plotX, plotZ + offset);
                    ctx.lineTo(plotX + plotSize, plotZ + offset);
                    ctx.stroke();
                }

                ctx.strokeStyle = 'rgba(220, 190, 95, 0.34)';
                ctx.lineWidth = 1.0;
                ctx.setLineDash([4 * scale, 4 * scale]);
                ctx.beginPath();
                ctx.moveTo(bx, bz);
                ctx.lineTo(bx + bSize, bz);
                ctx.moveTo(bx, bz);
                ctx.lineTo(bx, bz + bSize);
                ctx.stroke();
                ctx.setLineDash([]);
            }
        }

        const cx = 1000 * scale;
        const cz = 1000 * scale;
        ctx.fillStyle = '#384654';
        ctx.beginPath();
        ctx.arc(cx, cz, 72 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#24303c';
        ctx.beginPath();
        ctx.arc(cx, cz, 32 * scale, 0, Math.PI * 2);
        ctx.fill();

        const texture = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        disposables.push(texture);
        return texture;
    }

    class MapTerrainGround {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_industrial_2000';

            this.rootGroup = null;
            this.groundMesh = null;
            this.groundGeometry = null;
            this.platformMeshes = [];
            this.perimeterMeshes = [];
            this.registeredColliderIds = [];

            this.heightmap = null;
            this.tunnelSegments = [];
            this.spawnPoints = [];
            this.gridBlocks = [];

            this._disposables = [];
            this._unsubscribers = [];
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') {
                return optsMapId;
            }
            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (isRange || stateMap === 'firing_range') return 'firing_range';
                if (stateMap === 'warzone_ruined_street_legacy') return 'warzone_ruined_street_legacy';
                if (stateMap && typeof stateMap === 'string') return stateMap;
            }
            return 'warzone_industrial_2000';
        }

        _resolvePbrFactory(explicitFactory) {
            return explicitFactory
                || this.textureFactory
                || TacticalWarfare.PBRTextureFactory
                || TacticalWarfare.PbrMaterials
                || null;
        }

        _getPbrMaterial(presetName, customOpts, fallbackHex, fallbackRough, fallbackMetal) {
            const factory = this._resolvePbrFactory();
            if (factory && typeof factory.getMaterial === 'function') {
                if (customOpts) {
                    return factory.getMaterial(Object.assign({ preset: presetName }, customOpts));
                }
                return factory.getMaterial(presetName);
            }

            const THREE = global.THREE;
            const material = new THREE.MeshStandardMaterial({
                color: fallbackHex || 0x4b525a,
                roughness: typeof fallbackRough === 'number' ? fallbackRough : 0.88,
                metalness: typeof fallbackMetal === 'number' ? fallbackMetal : 0.08
            });
            this._disposables.push(material);
            return material;
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('09_map_terrain_ground.js requires global THREE');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.textureFactory = this._resolvePbrFactory(opts.pbrFactory || opts.textureFactory);
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('09_map_terrain_ground.js cannot find valid Three.js Scene');
            }

            this.setMap(this.currentMapId, opts);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        setMap(mapId, opts) {
            const THREE = global.THREE;
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;

            if (opts && (opts.pbrFactory || opts.textureFactory)) {
                this.textureFactory = this._resolvePbrFactory(opts.pbrFactory || opts.textureFactory);
            }

            this.currentMapId = nextId;
            this.clear();

            this.rootGroup = new THREE.Group();
            if (this.currentMapId === 'firing_range') {
                this.rootGroup.name = 'RangeEpoxyGroundGroup';
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this.rootGroup.name = 'WarzoneRuinedStreetLegacyGroup';
            } else {
                this.rootGroup.name = 'Warzone2000ModernCityTerrainGroup';
            }
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildRangeEpoxyFloor();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this._buildLegacyStreetGround();
            } else {
                this._buildWarzone2000Terrain();
            }

            this._registerWithPhysics();
            return this;
        }

        _bindEvents() {
            if (!EventBus) return;

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.setMap(this._resolveMapId(null));
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload) return;
                        if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                            const nextId = this._resolveMapId(null);
                            if (nextId !== this.currentMapId) {
                                this.setMap(nextId);
                            }
                        }
                    })
                );
            }
        }

        _buildGridBlockRegistry() {
            const list = [];
            for (let gz = 0; gz < 20; gz += 1) {
                for (let gx = 0; gx < 20; gx += 1) {
                    list.push(getBlockMetadata(gx, gz));
                }
            }
            this.gridBlocks = list;
            return list;
        }

        _generateHeightmapArray() {
            const cols = TERRAIN_CONFIG.heightmapCols;
            const rows = TERRAIN_CONFIG.heightmapRows;
            const cell = TERRAIN_CONFIG.heightmapCellSize;
            const half = TERRAIN_CONFIG.worldHalfSize;
            const data = new Float32Array(cols * rows);

            for (let row = 0; row < rows; row += 1) {
                const worldZ = -half + row * cell;
                const rowOffset = row * cols;
                for (let col = 0; col < cols; col += 1) {
                    const worldX = -half + col * cell;
                    data[rowOffset + col] = computeWarzone2000SurfaceHeight(worldX, worldZ);
                }
            }

            this.heightmap = data;
            return data;
        }

        _sampleHeightmapBilinear(x, z) {
            if (!this.heightmap) {
                return computeWarzone2000SurfaceHeight(x, z);
            }

            const half = TERRAIN_CONFIG.worldHalfSize;
            const cell = TERRAIN_CONFIG.heightmapCellSize;
            const cols = TERRAIN_CONFIG.heightmapCols;
            const rows = TERRAIN_CONFIG.heightmapRows;

            const fx = clamp((x + half) / cell, 0, cols - 1.0001);
            const fz = clamp((z + half) / cell, 0, rows - 1.0001);

            const c0 = Math.floor(fx);
            const r0 = Math.floor(fz);
            const c1 = Math.min(cols - 1, c0 + 1);
            const r1 = Math.min(rows - 1, r0 + 1);

            const tx = fx - c0;
            const tz = fz - r0;

            const h00 = this.heightmap[r0 * cols + c0];
            const h10 = this.heightmap[r0 * cols + c1];
            const h01 = this.heightmap[r1 * cols + c0];
            const h11 = this.heightmap[r1 * cols + c1];

            return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
        }

        _buildWarzone2000Terrain() {
            const THREE = global.THREE;

            this._buildGridBlockRegistry();
            this._generateHeightmapArray();
            this.tunnelSegments = [];
            this.spawnPoints = [];

            const size = TERRAIN_CONFIG.worldSize;
            const geometry = new THREE.PlaneGeometry(size, size, 1, 1);
            geometry.rotateX(-Math.PI * 0.5);
            this._disposables.push(geometry);

            const masterTex = createModernCityMasterGroundTexture(THREE, this._disposables);
            const baseMaterial = this._getPbrMaterial(
                'asphalt',
                { cacheKey: 'warzone2000_modern_city_base', repeatX: 40, repeatY: 40 },
                0x3b4047,
                0.90,
                0.06
            );

            let groundMat = baseMaterial;
            if (masterTex && baseMaterial && typeof baseMaterial.clone === 'function') {
                groundMat = baseMaterial.clone();
                groundMat.map = masterTex;
                groundMat.color = new THREE.Color(0xffffff);
                groundMat.needsUpdate = true;
                this._disposables.push(groundMat);
            }

            const ground = new THREE.Mesh(geometry, groundMat);
            ground.name = 'Warzone2000ModernCityGround';
            ground.position.set(0, -0.08, 0);
            ground.receiveShadow = true;
            ground.castShadow = false;
            if (ground.material) {
                ground.material.polygonOffset = true;
                ground.material.polygonOffsetFactor = 2;
                ground.material.polygonOffsetUnits = 2;
            }

            this.groundGeometry = geometry;
            this.groundMesh = ground;
            this.rootGroup.add(ground);

            this._buildCoastalSeaStrip();
            this._populateTerrainSpawnAnchors();
        }

        _buildCoastalSeaStrip() {
            const THREE = global.THREE;
            const seaGeo = new THREE.PlaneGeometry(16.0, TERRAIN_CONFIG.worldSize, 1, 1);
            seaGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(seaGeo);

            const seaMat = new THREE.MeshStandardMaterial({
                color: 0x163347,
                roughness: 0.22,
                metalness: 0.65
            });
            this._disposables.push(seaMat);

            const seaMesh = new THREE.Mesh(seaGeo, seaMat);
            seaMesh.name = 'WestCoastalHarborWater';
            seaMesh.position.set(-992.0, -0.35, 0.0);
            seaMesh.receiveShadow = true;
            this.platformMeshes.push(seaMesh);
            this.rootGroup.add(seaMesh);
        }

        _getAlignedBuildingHeight(x, z) {
            const buildings = TacticalWarfare.MapBuildings;
            if (!buildings || !buildings.westHeightmap) return null;

            const heightmap = buildings.westHeightmap;
            if (
                x < heightmap.minX ||
                x > heightmap.maxX ||
                z < heightmap.minZ ||
                z > heightmap.maxZ ||
                typeof heightmap.sampleHeight !== 'function'
            ) {
                return null;
            }

            const height = heightmap.sampleHeight(x, z);
            return typeof height === 'number' && Number.isFinite(height) ? height : null;
        }

        _populateTerrainSpawnAnchors() {
            const points = [];

            // 0. 中央 2×2 核心地標【蒼穹通訊塔與環形金融中心】
            points.push(
                { x: -48.0, y: 0.0, z: -24.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 48.0,  y: 0.0, z: -24.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0,   y: 3.6, z: -52.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0,   y: 54.0, z: 0.0,  sector: DISTRICT_TYPES.CORE_LANDMARK }
            );

            // 1. 摩天商業金融區
            const cbdCoords = [
                [-200, -200], [200, -200], [-200, 200], [200, 200],
                [-150, -300], [150, -300], [-150, 300], [150, 300],
                [-300, -100], [300, -100], [-300, 100], [300, 100]
            ];
            for (let i = 0; i < cbdCoords.length; i += 1) {
                points.push({ x: cbdCoords[i][0], y: 0.0, z: cbdCoords[i][1], sector: DISTRICT_TYPES.FINANCIAL_CBD });
            }

            // 2. 高密度商住混合區（東側與南側）
            const mixedCoords = [
                [450, 250], [650, 350], [850, 250],
                [450, 650], [650, 750], [850, 650],
                [-150, 650], [150, 650], [-250, 850], [250, 850]
            ];
            for (let i = 0; i < mixedCoords.length; i += 1) {
                points.push({ x: mixedCoords[i][0], y: 0.0, z: mixedCoords[i][1], sector: DISTRICT_TYPES.MIXED_COMMERCIAL });
            }

            // 3. 現代科技園區與退台式公寓（北側）
            const techCoords = [
                [-250, -650], [0, -650], [250, -650],
                [-150, -850], [150, -850], [550, -650], [750, -750]
            ];
            for (let i = 0; i < techCoords.length; i += 1) {
                points.push({ x: techCoords[i][0], y: 0.0, z: techCoords[i][1], sector: DISTRICT_TYPES.TECH_TERRACED });
            }

            // 4. 臨海自動化貨櫃港口與工業倉儲區（西側）
            const portCoords = [
                [-550, -350], [-550, 150], [-650, -150], [-650, 350],
                [-750, -250], [-750, 250], [-900, -650], [-900, 650]
            ];
            for (let i = 0; i < portCoords.length; i += 1) {
                const px = portCoords[i][0];
                const pz = portCoords[i][1];
                points.push({
                    x: px,
                    y: computeWarzone2000SurfaceHeight(px, pz),
                    z: pz,
                    sector: DISTRICT_TYPES.CONTAINER_PORT
                });
            }

            // 4b. 西側地下隧道網
            const tunnelCoords = [
                [-850, -450], [-850, 0], [-850, 450],
                [-930, -450], [-770, -450],
                [-930, 0], [-770, 0],
                [-930, 450], [-770, 450],
                [-850, -320], [-850, 320]
            ];
            for (let i = 0; i < tunnelCoords.length; i += 1) {
                points.push({
                    x: tunnelCoords[i][0],
                    y: TERRAIN_CONFIG.tunnelFloorY,
                    z: tunnelCoords[i][1],
                    sector: 'west_underground_tunnel'
                });
            }

            // 5. 都市高架橋（X = ±500, Z = ±500，高 10.8m）
            points.push(
                { x: -500.0, y: 10.85, z: -150.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                { x: 500.0,  y: 10.85, z: -150.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                { x: -150.0, y: 10.85, z: -500.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                { x: 150.0,  y: 10.85, z: 500.0,  sector: DISTRICT_TYPES.VIADUCT_CORRIDOR }
            );

            // 6. 市政中心廣場
            points.push(
                { x: -500.0, y: 0.0, z: -500.0, sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: 500.0,  y: 0.0, z: -500.0, sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: -500.0, y: 0.0, z: 500.0,  sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: 500.0,  y: 0.0, z: 500.0,  sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: 0.0,    y: 0.0, z: -350.0, sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: 0.0,    y: 0.0, z: 350.0,  sector: DISTRICT_TYPES.CIVIC_PLAZA }
            );

            this.spawnPoints = points;
        }

        // ====================================================================
        // 既有室內靶場與舊版微型街道完整保留
        // ====================================================================
        _buildRangeEpoxyFloor() {
            const THREE = global.THREE;
            const epoxyTexture = createEpoxyFloorTexture(THREE, this._disposables);

            const width = TERRAIN_CONFIG.rangeHalfWidth * 2;
            const length = TERRAIN_CONFIG.rangeFrontZ - TERRAIN_CONFIG.rangeBackZ;
            const centerZ = (TERRAIN_CONFIG.rangeFrontZ + TERRAIN_CONFIG.rangeBackZ) * 0.5;

            const geometry = new THREE.PlaneGeometry(width, length);
            geometry.rotateX(-Math.PI * 0.5);
            this._disposables.push(geometry);

            const material = new THREE.MeshStandardMaterial({
                color: 0x1c2026,
                map: epoxyTexture,
                roughness: 0.34,
                metalness: 0.42
            });
            this._disposables.push(material);

            const ground = new THREE.Mesh(geometry, material);
            ground.name = 'IndoorRangeEpoxyFloor';
            ground.position.set(0, 0, centerZ);
            ground.receiveShadow = true;

            this.groundGeometry = geometry;
            this.groundMesh = ground;
            this.rootGroup.add(ground);

            const stripeMaterial = new THREE.MeshStandardMaterial({
                color: 0x383e46,
                roughness: 0.5,
                metalness: 0.3
            });
            this._disposables.push(stripeMaterial);

            const markerZList = [-5.0, -15.0, -25.0, -35.0];
            for (let i = 0; i < markerZList.length; i += 1) {
                const stripeGeometry = new THREE.PlaneGeometry(width - 0.8, 0.08);
                stripeGeometry.rotateX(-Math.PI * 0.5);
                this._disposables.push(stripeGeometry);

                const stripe = new THREE.Mesh(stripeGeometry, stripeMaterial);
                stripe.position.set(0, 0.004, markerZList[i]);
                stripe.receiveShadow = true;
                this.rootGroup.add(stripe);
            }
        }

        _buildLegacyStreetGround() {
            const THREE = global.THREE;
            const size = TERRAIN_CONFIG.legacyGroundHalfSize * 2;
            const segments = TERRAIN_CONFIG.legacyGridSegments;

            const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
            geometry.rotateX(-Math.PI * 0.5);

            const position = geometry.attributes.position;
            const vertexCount = position.count;
            const colors = new Float32Array(vertexCount * 3);

            const roadColor = new THREE.Color(0x9ea4ad);
            const rubbleColor = new THREE.Color(0x7c8187);
            const tempColor = new THREE.Color();

            for (let i = 0; i < vertexCount; i += 1) {
                const x = position.getX(i);
                const z = position.getZ(i);
                const y = computeStreetGroundHeight(x, z);

                position.setY(i, y);

                const roadFactor = smoothstep(5.5, 13.0, Math.abs(x));
                tempColor.copy(roadColor).lerp(rubbleColor, roadFactor);

                colors[i * 3] = tempColor.r;
                colors[i * 3 + 1] = tempColor.g;
                colors[i * 3 + 2] = tempColor.b;
            }

            geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            geometry.computeVertexNormals();
            this._disposables.push(geometry);

            const asphaltTexture = createRuinedAsphaltTexture(THREE, this._disposables);

            const material = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: asphaltTexture,
                vertexColors: true,
                roughness: 0.86,
                metalness: 0.12
            });
            this._disposables.push(material);

            const ground = new THREE.Mesh(geometry, material);
            ground.name = 'WarzoneRuinedStreetGround';
            ground.receiveShadow = true;

            this.groundGeometry = geometry;
            this.groundMesh = ground;
            this.rootGroup.add(ground);

            const dashMaterial = new THREE.MeshStandardMaterial({
                color: 0x8e8664,
                roughness: 0.85,
                metalness: 0.05
            });
            this._disposables.push(dashMaterial);

            const dashGeometry = new THREE.PlaneGeometry(0.18, 2.4);
            dashGeometry.rotateX(-Math.PI * 0.5);
            this._disposables.push(dashGeometry);

            for (let z = 14; z >= -28; z -= 6) {
                if (z === -2) continue;
                const dash = new THREE.Mesh(dashGeometry, dashMaterial);
                dash.position.set(0, computeStreetGroundHeight(0, z) + 0.015, z);
                dash.receiveShadow = true;
                this.rootGroup.add(dash);
            }
        }

        // ====================================================================
        // 物理碰撞箱註冊（AABB）
        // ====================================================================
        _registerWithPhysics() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') {
                return;
            }

            if (typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i += 1) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            if (this.currentMapId === 'firing_range') {
                const halfWidth = TERRAIN_CONFIG.rangeHalfWidth;
                const frontZ = TERRAIN_CONFIG.rangeFrontZ;
                const backZ = TERRAIN_CONFIG.rangeBackZ;

                const bounds = [
                    { id: 'range_bound_n', minX: -halfWidth, maxX: halfWidth, minY: -1, maxY: 6, minZ: backZ - 1, maxZ: backZ },
                    { id: 'range_bound_s', minX: -halfWidth, maxX: halfWidth, minY: -1, maxY: 6, minZ: frontZ, maxZ: frontZ + 1 },
                    { id: 'range_bound_w', minX: -halfWidth - 1, maxX: -halfWidth, minY: -1, maxY: 6, minZ: backZ, maxZ: frontZ },
                    { id: 'range_bound_e', minX: halfWidth, maxX: halfWidth + 1, minY: -1, maxY: 6, minZ: backZ, maxZ: frontZ }
                ];

                for (let i = 0; i < bounds.length; i += 1) {
                    const bound = bounds[i];
                    this.physics.addBoxCollider({
                        id: bound.id,
                        minX: bound.minX,
                        maxX: bound.maxX,
                        minY: bound.minY,
                        maxY: bound.maxY,
                        minZ: bound.minZ,
                        maxZ: bound.maxZ,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: false
                    });
                    this.registeredColliderIds.push(bound.id);
                }
                return;
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                const half = 26.0;
                const height = 6.0;
                const thickness = 1.2;

                const wallBoxes = [
                    { id: 'street_bound_n', minX: -half, maxX: half, minY: -1, maxY: height, minZ: -34 - thickness, maxZ: -34 },
                    { id: 'street_bound_s', minX: -half, maxX: half, minY: -1, maxY: height, minZ: 24, maxZ: 24 + thickness },
                    { id: 'street_bound_w', minX: -half - thickness, maxX: -half, minY: -1, maxY: height, minZ: -34, maxZ: 24 },
                    { id: 'street_bound_e', minX: half, maxX: half + thickness, minY: -1, maxY: height, minZ: -34, maxZ: 24 }
                ];

                for (let i = 0; i < wallBoxes.length; i += 1) {
                    const wall = wallBoxes[i];
                    this.physics.addBoxCollider({
                        id: wall.id,
                        minX: wall.minX,
                        maxX: wall.maxX,
                        minY: wall.minY,
                        maxY: wall.maxY,
                        minZ: wall.minZ,
                        maxZ: wall.maxZ,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: false
                    });
                    this.registeredColliderIds.push(wall.id);
                }
                return;
            }

            const half = TERRAIN_CONFIG.worldHalfSize;
            const height = 220.0;
            const thickness = 4.0;

            const perimeterBoxes = [
                { id: 'wz2000_bound_n', minX: -half, maxX: half, minY: -20, maxY: height, minZ: -half - thickness, maxZ: -half },
                { id: 'wz2000_bound_s', minX: -half, maxX: half, minY: -20, maxY: height, minZ: half, maxZ: half + thickness },
                { id: 'wz2000_bound_w', minX: -half - thickness, maxX: -half, minY: -20, maxY: height, minZ: -half, maxZ: half },
                { id: 'wz2000_bound_e', minX: half, maxX: half + thickness, minY: -20, maxY: height, minZ: -half, maxZ: half }
            ];

            for (let i = 0; i < perimeterBoxes.length; i += 1) {
                const bound = perimeterBoxes[i];
                this.physics.addBoxCollider({
                    id: bound.id,
                    minX: bound.minX,
                    maxX: bound.maxX,
                    minY: bound.minY,
                    maxY: bound.maxY,
                    minZ: bound.minZ,
                    maxZ: bound.maxZ,
                    surfaceType: 'concrete',
                    blocksMovement: true,
                    blocksBullets: false,
                    isDynamic: false
                });
                this.registeredColliderIds.push(bound.id);
            }
        }

        // ====================================================================
        // 公開空間查詢、分區查詢與隨機刷怪點位介面
        // ====================================================================
        getHeightAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 0.0;
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return computeStreetGroundHeight(x, z);
            }

            const buildingHeight = this._getAlignedBuildingHeight(x, z);
            if (buildingHeight !== null) {
                return buildingHeight;
            }

            return this._sampleHeightmapBilinear(x, z);
        }

        getSurfaceHeightAt(x, currentY, z) {
            if (this.currentMapId === 'firing_range') {
                return 0.0;
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return computeStreetGroundHeight(x, z);
            }

            const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
            if (tunnelInfo) {
                if (tunnelInfo.kind === 'portal') {
                    return tunnelInfo.floorY;
                }
                if (tunnelInfo.kind === 'shaft' && typeof currentY === 'number' && currentY < -1.1) {
                    return tunnelInfo.floorY;
                }
                if (tunnelInfo.kind === 'overpass') {
                    return Math.max(this.getHeightAt(x, z), tunnelInfo.minSurfaceY);
                }
            }

            const viaductY = evaluateViaductElevation(x, currentY, z);
            if (viaductY !== null) {
                return viaductY;
            }

            const plazaY = evaluateDistrictPlazaElevation(x, currentY, z);
            if (plazaY !== null) {
                return plazaY;
            }

            return this.getHeightAt(x, z);
        }

        isInsideTunnel(x, y, z) {
            if (this.currentMapId === 'firing_range' || this.currentMapId === 'warzone_ruined_street_legacy') {
                return false;
            }

            const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
            if (!tunnelInfo || tunnelInfo.kind !== 'shaft') {
                return false;
            }

            return typeof y === 'number'
                && y >= TERRAIN_CONFIG.tunnelFloorY - 0.5
                && y <= TERRAIN_CONFIG.tunnelCeilingY + 0.8;
        }

        getSurfaceTypeAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 'concrete';
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return Math.abs(x) <= 7.5 ? 'concrete' : 'dirt';
            }

            const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
            if (tunnelInfo && (tunnelInfo.kind === 'shaft' || tunnelInfo.kind === 'portal')) {
                return 'concrete';
            }

            if (x < TERRAIN_CONFIG.coastWaterEdgeX) {
                return 'water';
            }

            if (x < TERRAIN_CONFIG.westHillMaxX) {
                const gridZ = Math.floor((z + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
                const isPortWharfBlock = (gridZ % 2 === 0) && x > -880.0;
                return isPortWharfBlock ? 'concrete' : 'dirt';
            }

            return 'concrete';
        }

        getDistrictAt(x, z) {
            if (this.currentMapId === 'firing_range' || this.currentMapId === 'warzone_ruined_street_legacy') {
                return this.currentMapId;
            }
            const gx = Math.floor((x + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
            const gz = Math.floor((z + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
            return classifyGridCell(gx, gz);
        }

        getBlockInfoAt(x, z) {
            const gx = Math.floor((x + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
            const gz = Math.floor((z + TERRAIN_CONFIG.worldHalfSize) / ARCHITECT_CONSTRAINTS.blockSize);
            return getBlockMetadata(gx, gz);
        }

        getArchitectConstraints() {
            return ARCHITECT_CONSTRAINTS;
        }

        getPlayBounds() {
            if (this.currentMapId === 'firing_range') {
                return {
                    minX: -TERRAIN_CONFIG.rangeHalfWidth,
                    maxX: TERRAIN_CONFIG.rangeHalfWidth,
                    minZ: TERRAIN_CONFIG.rangeBackZ,
                    maxZ: TERRAIN_CONFIG.rangeFrontZ
                };
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return {
                    minX: -24.0,
                    maxX: 24.0,
                    minZ: -32.0,
                    maxZ: 22.0
                };
            }
            const limit = TERRAIN_CONFIG.worldHalfSize - 4.0;
            return {
                minX: -limit,
                maxX: limit,
                minZ: -limit,
                maxZ: limit
            };
        }

        getHeightmapData() {
            if (!this.heightmap) return null;
            return {
                grid: this.heightmap,
                cols: TERRAIN_CONFIG.heightmapCols,
                rows: TERRAIN_CONFIG.heightmapRows,
                cellSize: TERRAIN_CONFIG.heightmapCellSize,
                minX: -TERRAIN_CONFIG.worldHalfSize,
                maxX: TERRAIN_CONFIG.worldHalfSize,
                minZ: -TERRAIN_CONFIG.worldHalfSize,
                maxZ: TERRAIN_CONFIG.worldHalfSize
            };
        }

        getSpawnPoints() {
            return this.spawnPoints.slice();
        }

        getEnemySpawnCandidates() {
            return this.spawnPoints.slice();
        }

        getRandomSpawnPoints(count, playerPos) {
            const pool = this.spawnPoints.slice();
            for (let i = pool.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const temp = pool[i];
                pool[i] = pool[j];
                pool[j] = temp;
            }

            if (!playerPos || typeof playerPos.x !== 'number') {
                return pool.slice(0, count || pool.length);
            }

            const filtered = pool.filter((point) => Math.hypot(point.x - playerPos.x, point.z - playerPos.z) >= 35.0);
            return filtered.slice(0, count || filtered.length);
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i += 1) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this._disposables.length; i += 1) {
                const disposable = this._disposables[i];
                if (disposable && typeof disposable.dispose === 'function') {
                    disposable.dispose();
                }
            }
            this._disposables = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }

            this.rootGroup = null;
            this.groundMesh = null;
            this.groundGeometry = null;
            this.platformMeshes = [];
            this.perimeterMeshes = [];
            this.tunnelSegments = [];
            this.spawnPoints = [];
            this.gridBlocks = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i += 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clear();
            this.heightmap = null;
            this.initialized = false;
        }
    }

    const mapTerrainGroundInstance = new MapTerrainGround();

    const moduleExport = {
        MapTerrainGroundClass: MapTerrainGround,
        instance: mapTerrainGroundInstance,
        ARCHITECT_CONSTRAINTS: ARCHITECT_CONSTRAINTS,
        DISTRICT_TYPES: DISTRICT_TYPES,
        LANDMARK_SPECS: LANDMARK_SPECS,
        TERRAIN_CONFIG: TERRAIN_CONFIG,
        WEST_TUNNEL_LAYOUT: WEST_TUNNEL_LAYOUT,
        snapToModule: snapToModule,
        classifyGridCell: classifyGridCell,
        getBlockMetadata: getBlockMetadata,
        computeWarzone2000SurfaceHeight: computeWarzone2000SurfaceHeight,
        computeStreetGroundHeight: computeStreetGroundHeight,
        evaluateTunnelPortalAndShaft: evaluateTunnelPortalAndShaft,
        evaluateViaductElevation: evaluateViaductElevation,
        evaluateDistrictPlazaElevation: evaluateDistrictPlazaElevation
    };

    TacticalWarfare.MapTerrainGround = mapTerrainGroundInstance;
    TacticalWarfare.registerModule('09_map_terrain_ground', moduleExport);
})(window);
