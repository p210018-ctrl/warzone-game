(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('10_map_buildings.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // ========================================================================
    // 1. 常數、四大建築工程模數與 2000 × 2000 固定座標系定義
    // ========================================================================

    const RANGE_DIMENSIONS = Object.freeze({
        halfWidth: 11.5,
        wallHeight: 6.2,
        frontZ: 14.0,
        backZ: -44.0
    });

    const SHOOTING_LANES_X = Object.freeze([-6.6, -2.2, 2.2, 6.6]);

    // 四大建築工程級硬性約束常數（Architect Constraints）
    const ARCHITECT_CONSTRAINTS = Object.freeze({
        blockSize: 100.0,          // 單一街區尺寸 100 × 100
        gridCount: 20,             // 20 × 20 = 400 個區塊
        roadWidth: 12.0,           // 四周外圍雙向馬路總寬 12.0（每側 6.0）
        sidewalkWidth: 4.0,        // 人行道寬 4.0
        buildableSize: 68.0,       // 100 - 12 - 2*4 = 68.0 × 68.0 可建地
        moduleSize: 4.0,           // 4.0 單位結構軸線網格
        structuralCells: 17,       // 68 / 4.0 = 17 × 17 結構格
        wallThickness: 0.4,        // 外牆統一厚度 0.4
        columnSize: 0.6,           // 轉角鋼筋混凝土承重柱 0.6 × 0.6
        floorHeight: 3.6,          // 標準層高 3.6
        shopFloorHeight: 4.2,      // 商住區底層臨街商鋪挑高 4.2
        coreCells: 2,              // 核心筒 2×2 結構格（8.0 × 8.0 單位）
        stairStepRise: 0.2,        // 雙跑剪刀式樓梯階高 0.2（18 階 = 3.6）
        stairStepRun: 0.3,         // 雙跑剪刀式樓梯階深 0.3
        doorWidth: 1.2,            // 標準門洞寬 1.2
        doorHeight: 2.2,           // 標準門洞高 2.2
        windowSillY: 1.0,          // 標準窗戶離地 1.0
        windowWidth: 2.4,          // 標準窗戶寬 2.4
        windowHeight: 1.8,         // 標準窗戶高 1.8
        parapetHeight: 1.2,        // 屋頂混凝土女兒牆高 1.2
        glassRailHeight: 1.1,      // 露台鋼化玻璃護欄高 1.1
        balconyDepth: 1.2,         // 商住外挑陽台深 1.2
        mixedInnerAlleyWidth: 8.0, // 商住混合區十字柏油內巷寬 8.0
        setbackIntervalFloors: 3,  // 退台式公寓每 3 層（10.8）內縮一格
        garageRampAngleDeg: 15.0,  // 地下車庫坡道精準 15 度傾角
        containerLength: 12.0,     // ISO 40呎貨櫃長 12.0
        containerWidth: 2.4,       // ISO 40呎貨櫃寬 2.4
        containerHeight: 2.6,      // ISO 40呎貨櫃高 2.6
        containerAisleWidth: 3.2,  // 貨櫃陣列排間戰術通道寬 3.2
        containerMaxStack: 4,      // 貨櫃最大堆疊層數 4 層
        gantryRailGauge: 24.0,     // 龍門吊軌道軌距 24.0
        warehouseWidth: 60.0,      // 鋼結構倉庫寬 60.0
        warehouseDepth: 40.0,      // 鋼結構倉庫深 40.0
        viaductHeight: 10.8,       // 都市高架橋面高 10.8（3 層模數）
        viaductWidth: 16.0,        // 高架橋面寬 16.0
        viaductBarrierHeight: 1.1, // 高架防撞護欄高 1.1
        viaductPierSpacing: 32.0,  // 每 32 單位（8 模數）中央 T 型橋墩
        viaductRampSpacing: 300.0, // 每 300 單位上下匝道與人行天橋
        perimeterWallHeight: 14.4  // 外圍隔離牆高 14.4（4 層模數）
    });

    // 2000 × 2000 固定座標系（對齊 09_map_terrain_ground.js: X, Z ∈ [-1000, +1000]）
    const BATTLEFIELD_BOUNDS = Object.freeze({
        size: 2000.0,
        halfSize: 1000.0,
        minX: -1000.0,
        maxX: 1000.0,
        minZ: -1000.0,
        maxZ: 1000.0,
        spatialCellSize: 50.0,
        westHillMinX: -1000.0,
        westHillMaxX: -700.0,
        westZone: Object.freeze({ minX: -1000.0, maxX: -400.0 }),
        centralZone: Object.freeze({ minX: -400.0, maxX: 400.0 }),
        eastZone: Object.freeze({ minX: 400.0, maxX: 1000.0 })
    });

    // 與 09 號模組完全一致的西側地下隧道參數
    const WEST_TUNNEL_SPEC = Object.freeze({
        transverseZ: Object.freeze([-450.0, 0.0, 450.0]),
        transverseMinX: -970.0,
        transverseMaxX: -730.0,
        spineX: -850.0,
        spineMinZ: -480.0,
        spineMaxZ: 480.0,
        floorY: -5.6,
        ceilingY: -1.2,
        clearHeight: 4.4,
        innerHalfWidth: 3.8,
        wallThickness: 1.2,
        rampLength: 18.0
    });

    // 七大都市分區代碼（與 09_map_terrain_ground.js 完全一致）
    const DISTRICT_TYPES = Object.freeze({
        CORE_LANDMARK: 'core_skyline_landmark',         // 0. 中央 2×2 蒼穹通訊塔與環形金融中心（4 區塊）
        FINANCIAL_CBD: 'skyscraper_financial_cbd',      // 1. 摩天商業金融區（~60 區塊）
        MIXED_COMMERCIAL: 'high_density_mixed_use',     // 2. 高密度商住混合區（~110 區塊）
        TECH_TERRACED: 'modern_tech_terraced_park',     // 3. 現代科技園區與退台式公寓（~80 區塊）
        CONTAINER_PORT: 'coastal_container_port',       // 4. 臨海自動化貨櫃港口與工業倉儲區（~70 區塊）
        VIADUCT_CORRIDOR: 'urban_viaduct_corridor',     // 5. 都市高架橋與立體交通樞紐網（線性 40 區塊）
        CIVIC_PLAZA: 'civic_center_plaza'               // 6. 市政中心廣場與邊界節點（~36 區塊）
    });

    // 中央核心地標規格（與 09_map_terrain_ground.js LANDMARK_SPECS 完全對齊）
    const LANDMARK_SPECS = Object.freeze({
        centerX: 0.0,
        centerZ: 0.0,
        footprintSize: 200.0,
        atriumOuterRadius: 72.0, // 外徑 144
        atriumInnerRadius: 32.0, // 內徑 64
        atriumSunkenY: -1.8,
        mallFloors: 3,
        mallHeight: 10.8,
        diagonalTrussCount: 16,
        towerHeight: 180.0,
        towerFloors: 50,
        skybridgeHeights: Object.freeze([54.0, 108.0, 151.2])
    });

    // 真實 ISO 40呎貨櫃標準規格（長 12.0 × 寬 2.4 × 高 2.6）
    const CONTAINER_SPECS = Object.freeze([
        { id: '40ft_iso', width: 2.4, height: 2.6, depth: 12.0 }
    ]);

    const CONTAINER_PALETTE = Object.freeze([
        0x244a6e, // 海運深藍
        0x7a3827, // 氧化銹紅
        0x3d4d40, // 軍用橄欖綠
        0x363f48, // 工業鋼鐵灰
        0x86662d, // 貨運赭黃
        0x28585b  // 遠洋集裝箱青
    ]);

    // 保留舊版殘破街道配置表（向後相容）
    const WARZONE_STREET_BUILDINGS = Object.freeze([
        { id: 'ruin_west_front_block', kind: 'ruined_building', x: -13.5, z: 14.0, width: 8.5, height: 6.8, depth: 10.5, rotationY: 0.04, color: 0x4c5157, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_west_mid_wall', kind: 'broken_wall', x: -11.2, z: 0.5, width: 2.2, height: 3.1, depth: 8.4, rotationY: -0.05, color: 0x565c63, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_west_north_tower', kind: 'ruined_building', x: -14.5, z: -16.5, width: 9.2, height: 8.2, depth: 11.0, rotationY: -0.03, color: 0x43484e, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_east_front_block', kind: 'ruined_building', x: 13.5, z: 13.0, width: 8.5, height: 7.4, depth: 10.0, rotationY: -0.04, color: 0x484d53, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_east_mid_bunker', kind: 'ruined_building', x: 12.6, z: -1.5, width: 6.8, height: 4.3, depth: 7.8, rotationY: 0.06, color: 0x525860, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_east_north_block', kind: 'ruined_building', x: 14.2, z: -17.5, width: 9.0, height: 6.5, depth: 10.5, rotationY: 0.03, color: 0x454a50, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'street_barrier_south', kind: 'barricade', x: -2.6, z: 9.5, width: 4.2, height: 1.25, depth: 1.15, rotationY: 0.14, color: 0x5d636b, surfaceType: 'concrete', hasRebar: false, damagedTop: true },
        { id: 'street_barrier_center_east', kind: 'barricade', x: 4.4, z: -2.0, width: 4.6, height: 1.3, depth: 1.2, rotationY: -0.22, color: 0x535961, surfaceType: 'concrete', hasRebar: false, damagedTop: true }
    ]);

    // ========================================================================
    // 2. 確定性數學與 AABB 幾何工具
    // ========================================================================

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

    // 確定性 2D 雜湊 [0, 1)，保證每次重建建築佈局完全相同
    function hash2D(ix, iz, seed) {
        const s = seed || 0;
        let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s, 1442695041);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    }

    function computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX) {
        const hw = width * 0.5;
        const hd = depth * 0.5;
        const cy = Math.abs(Math.cos(rotY || 0));
        const sy = Math.abs(Math.sin(rotY || 0));
        const extentX = hw * cy + hd * sy;
        const extentZ = hw * sy + hd * cy;

        let minY = baseY;
        let maxY = baseY + height;
        if (rotX && Math.abs(rotX) > 1e-4) {
            const halfSpanY = (height * Math.abs(Math.cos(rotX)) + depth * Math.abs(Math.sin(rotX))) * 0.5;
            const centerY = baseY + height * 0.5;
            minY = centerY - halfSpanY;
            maxY = centerY + halfSpanY;
        }

        return {
            minX: x - extentX,
            maxX: x + extentX,
            minY: minY,
            maxY: maxY,
            minZ: z - extentZ,
            maxZ: z + extentZ
        };
    }

    // ========================================================================
    // 3. 程式化 PBR 建築貼圖工廠
    // ========================================================================

    function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isSRGB, disposables) {
        const tex = new THREE.CanvasTexture(canvas);
        if (isSRGB && THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX || 1, repeatY || 1);
        tex.needsUpdate = true;
        disposables.push(tex);
        return tex;
    }

    function createConcretePBRTextures(THREE, disposables, repeatX, repeatY) {
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        dCtx.fillStyle = '#8b9199';
        dCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, size, size);

        // 預製混凝土模數接縫與模板孔洞
        dCtx.strokeStyle = 'rgba(42, 46, 52, 0.45)';
        dCtx.lineWidth = 2;
        bCtx.strokeStyle = '#383838';
        bCtx.lineWidth = 2;
        for (let g = 0; g <= size; g += 64) {
            dCtx.beginPath(); dCtx.moveTo(g, 0); dCtx.lineTo(g, size); dCtx.stroke();
            dCtx.beginPath(); dCtx.moveTo(0, g); dCtx.lineTo(size, g); dCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(g, 0); bCtx.lineTo(g, size); bCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(0, g); bCtx.lineTo(size, g); bCtx.stroke();
        }

        for (let i = 0; i < 1600; i++) {
            const x = (i * 73) % size;
            const y = (i * 137) % size;
            const light = i % 3 === 0;
            dCtx.fillStyle = light ? 'rgba(215,220,226,0.09)' : 'rgba(30,34,38,0.11)';
            dCtx.fillRect(x, y, 2, 2);
            bCtx.fillStyle = light ? 'rgba(210,210,210,0.15)' : 'rgba(50,50,50,0.15)';
            bCtx.fillRect(x, y, 2, 2);
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, repeatX, repeatY, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, repeatX, repeatY, false, disposables)
        };
    }

    function createAsphaltRoadPBRTextures(THREE, disposables, repeatX, repeatY) {
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        dCtx.fillStyle = '#25292f';
        dCtx.fillRect(0, 0, size, size);

        for (let i = 0; i < 2200; i++) {
            const x = (i * 61) % size;
            const y = (i * 109) % size;
            dCtx.fillStyle = i % 2 === 0 ? 'rgba(95,102,112,0.12)' : 'rgba(12,14,17,0.22)';
            dCtx.fillRect(x, y, 2, 2);
        }

        // 雙向道路中央雙黃線與兩側白色邊線
        dCtx.fillStyle = '#c49a38';
        dCtx.fillRect(size * 0.5 - 3, 0, 2, size);
        dCtx.fillRect(size * 0.5 + 1, 0, 2, size);

        dCtx.fillStyle = 'rgba(220, 226, 232, 0.72)';
        dCtx.fillRect(8, 0, 3, size);
        dCtx.fillRect(size - 11, 0, 3, size);

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, repeatX, repeatY, true, disposables)
        };
    }

    function createCorrugatedMetalPBRTextures(THREE, disposables) {
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        for (let x = 0; x < size; x++) {
            const wave = Math.sin((x / size) * Math.PI * 32);
            const shade = Math.round(135 + wave * 34);
            dCtx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
            dCtx.fillRect(x, 0, 1, size);

            const bump = Math.round(128 + wave * 96);
            bCtx.fillStyle = `rgb(${bump},${bump},${bump})`;
            bCtx.fillRect(x, 0, 1, size);
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, 2, 1, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, 2, 1, false, disposables)
        };
    }

    function createCurtainWallFacadeTexture(THREE, disposables, variant) {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        if (variant === 'louver_silver') {
            ctx.fillStyle = '#aeb6bf';
            ctx.fillRect(0, 0, size, size);
            ctx.fillStyle = '#203242';
            ctx.fillRect(24, 36, size - 48, size - 72);
            // 豎向鋁板百葉
            ctx.fillStyle = '#cdd4dc';
            for (let x = 16; x < size - 16; x += 16) {
                ctx.fillRect(x, 0, 5, size);
            }
        } else if (variant === 'steel_exoskeleton') {
            ctx.fillStyle = '#1d3247';
            ctx.fillRect(0, 0, size, size);
            ctx.strokeStyle = '#181c20';
            ctx.lineWidth = 14;
            ctx.strokeRect(7, 7, size - 14, size - 14);
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.lineTo(size, size);
            ctx.moveTo(size, 0); ctx.lineTo(0, size);
            ctx.stroke();
        } else {
            // deep_blue_glass
            ctx.fillStyle = '#152b42';
            ctx.fillRect(0, 0, size, size);
            const grad = ctx.createLinearGradient(0, 0, size, size);
            grad.addColorStop(0, 'rgba(90, 155, 210, 0.28)');
            grad.addColorStop(0.5, 'rgba(20, 45, 72, 0.12)');
            grad.addColorStop(1, 'rgba(130, 185, 230, 0.24)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, size, size);
            ctx.strokeStyle = '#2b3540';
            ctx.lineWidth = 8;
            ctx.strokeRect(4, 4, size - 8, size - 8);
            ctx.fillRect(0, size * 0.72, size, 12);
        }

        return finalizeCanvasTexture(THREE, canvas, 1, 1, true, disposables);
    }

    function createHelipadTexture(THREE, disposables) {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#2a3038';
        ctx.fillRect(0, 0, size, size);

        // 外圍黃色警戒環
        ctx.strokeStyle = '#e0a928';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.arc(size * 0.5, size * 0.5, size * 0.41, 0, Math.PI * 2);
        ctx.stroke();

        // 中央白色 H 標線
        ctx.fillStyle = '#e8edf2';
        ctx.fillRect(size * 0.34, size * 0.26, 18, size * 0.48);
        ctx.fillRect(size * 0.66 - 18, size * 0.26, 18, size * 0.48);
        ctx.fillRect(size * 0.34, size * 0.46, size * 0.32, 18);

        return finalizeCanvasTexture(THREE, canvas, 1, 1, true, disposables);
    }

    function createAcousticFoamTexture(THREE, disposables) {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#242930';
        ctx.fillRect(0, 0, size, size);
        ctx.strokeStyle = '#14171c';
        ctx.lineWidth = 2;
        for (let i = 0; i <= size; i += 16) {
            ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
        }
        return finalizeCanvasTexture(THREE, canvas, 8, 4, true, disposables);
    }

    function createIndustrialWallTexture(THREE, disposables) {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#4e555e';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#d49b27';
        ctx.fillRect(0, size - 28, size, 14);
        ctx.fillStyle = '#1b1e22';
        for (let x = 0; x < size; x += 32) {
            ctx.fillRect(x, size - 28, 16, 14);
        }
        return finalizeCanvasTexture(THREE, canvas, 6, 2, true, disposables);
    }

    // ========================================================================
    // 4. 西側高度圖與地下隧道（與 09_map_terrain_ground.js 逐位元一致）
    // ========================================================================

    class WestHillHeightmap {
        constructor() {
            this.minX = BATTLEFIELD_BOUNDS.westHillMinX; // -1000.0
            this.maxX = BATTLEFIELD_BOUNDS.westHillMaxX; // -700.0
            this.minZ = BATTLEFIELD_BOUNDS.minZ;         // -1000.0
            this.maxZ = BATTLEFIELD_BOUNDS.maxZ;         // +1000.0
            this.tunnelFloorY = WEST_TUNNEL_SPEC.floorY; // -5.6
            this.tunnelCeilingY = WEST_TUNNEL_SPEC.ceilingY; // -1.2
        }

        evaluateTunnel(x, z) {
            const hw = WEST_TUNNEL_SPEC.innerHalfWidth;
            const wallOut = hw + WEST_TUNNEL_SPEC.wallThickness;
            const rampLen = WEST_TUNNEL_SPEC.rampLength;
            const floorY = WEST_TUNNEL_SPEC.floorY;

            // 1. 東西向地下隧道主體
            for (let i = 0; i < WEST_TUNNEL_SPEC.transverseZ.length; i++) {
                const tz = WEST_TUNNEL_SPEC.transverseZ[i];
                if (Math.abs(z - tz) <= hw && x >= WEST_TUNNEL_SPEC.transverseMinX && x <= WEST_TUNNEL_SPEC.transverseMaxX) {
                    return { kind: 'shaft', floorY: floorY, ceilingY: WEST_TUNNEL_SPEC.ceilingY };
                }
            }

            // 2. 南北向地下主幹隧道
            if (Math.abs(x - WEST_TUNNEL_SPEC.spineX) <= hw && z >= WEST_TUNNEL_SPEC.spineMinZ && z <= WEST_TUNNEL_SPEC.spineMaxZ) {
                return { kind: 'shaft', floorY: floorY, ceilingY: WEST_TUNNEL_SPEC.ceilingY };
            }

            // 3. 東西向入口斜坡
            for (let i = 0; i < WEST_TUNNEL_SPEC.transverseZ.length; i++) {
                const tz = WEST_TUNNEL_SPEC.transverseZ[i];
                if (Math.abs(z - tz) > wallOut + 1.0) continue;
                if (x > WEST_TUNNEL_SPEC.transverseMaxX && x <= WEST_TUNNEL_SPEC.transverseMaxX + rampLen) {
                    const t = clamp((x - WEST_TUNNEL_SPEC.transverseMaxX) / rampLen, 0, 1);
                    return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
                }
                if (x < WEST_TUNNEL_SPEC.transverseMinX && x >= WEST_TUNNEL_SPEC.transverseMinX - rampLen) {
                    const t = clamp((WEST_TUNNEL_SPEC.transverseMinX - x) / rampLen, 0, 1);
                    return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
                }
            }

            // 4. 南北向端部入口斜坡
            if (z < WEST_TUNNEL_SPEC.spineMinZ && z >= WEST_TUNNEL_SPEC.spineMinZ - rampLen && Math.abs(x - WEST_TUNNEL_SPEC.spineX) <= wallOut + 1.0) {
                const t = clamp((WEST_TUNNEL_SPEC.spineMinZ - z) / rampLen, 0, 1);
                return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
            }
            if (z > WEST_TUNNEL_SPEC.spineMaxZ && z <= WEST_TUNNEL_SPEC.spineMaxZ + rampLen && Math.abs(x - WEST_TUNNEL_SPEC.spineX) <= wallOut + 1.0) {
                const t = clamp((z - WEST_TUNNEL_SPEC.spineMaxZ) / rampLen, 0, 1);
                return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
            }

            // 5. 隧道覆土保護帶
            for (let i = 0; i < WEST_TUNNEL_SPEC.transverseZ.length; i++) {
                const tz = WEST_TUNNEL_SPEC.transverseZ[i];
                if (x >= WEST_TUNNEL_SPEC.transverseMinX - 4.0 && x <= WEST_TUNNEL_SPEC.transverseMaxX + 4.0 && Math.abs(z - tz) <= wallOut + 6.0) {
                    return { kind: 'overpass', minSurfaceY: 2.6 };
                }
            }
            if (z >= WEST_TUNNEL_SPEC.spineMinZ - 4.0 && z <= WEST_TUNNEL_SPEC.spineMaxZ + 4.0 && Math.abs(x - WEST_TUNNEL_SPEC.spineX) <= wallOut + 6.0) {
                return { kind: 'overpass', minSurfaceY: 2.6 };
            }

            return null;
        }

        // 與 09_map_terrain_ground.js computeWarzone2000SurfaceHeight 完全一致
        sampleHeight(x, z) {
            if (x < this.minX || x > this.maxX) return 0.0;

            const gridZ = Math.floor((z + BATTLEFIELD_BOUNDS.halfSize) / 100.0);
            const isPortWharfBlock = (gridZ % 2 === 0) && x > -880.0;
            if (isPortWharfBlock) return 0.0;

            const edgeBlend =
                smoothstep(-710.0, -760.0, x) *
                (1.0 - smoothstep(-955.0, -990.0, x));

            const ridge1 = Math.sin(x * 0.018 + 0.4) * Math.cos(z * 0.012) * 3.8;
            const ridge2 = Math.cos(x * 0.008 + z * 0.009) * 3.2;

            let height = Math.max(0.0, (4.2 + ridge1 + ridge2) * edgeBlend);

            const tunnelInfo = this.evaluateTunnel(x, z);
            if (tunnelInfo) {
                if (tunnelInfo.kind === 'portal') return tunnelInfo.floorY;
                if (tunnelInfo.kind === 'overpass') height = Math.max(height, tunnelInfo.minSurfaceY);
            }

            return clamp(height, 0.0, 12.0);
        }
    }

    // ========================================================================
    // 5. 空間碰撞網格與 InstancedMesh 合批收集器
    // ========================================================================

    class SpatialColliderGrid {
        constructor(cellSize) {
            this.cellSize = cellSize || 50.0;
            this.cells = new Map();
            this.items = [];
        }

        clear() {
            this.cells.clear();
            this.items = [];
        }

        insert(entry) {
            this.items.push(entry);
            const aabb = entry.aabb;
            const minCx = Math.floor(aabb.minX / this.cellSize);
            const maxCx = Math.floor(aabb.maxX / this.cellSize);
            const minCz = Math.floor(aabb.minZ / this.cellSize);
            const maxCz = Math.floor(aabb.maxZ / this.cellSize);

            for (let cx = minCx; cx <= maxCx; cx++) {
                for (let cz = minCz; cz <= maxCz; cz++) {
                    const key = cx + ',' + cz;
                    let bucket = this.cells.get(key);
                    if (!bucket) {
                        bucket = [];
                        this.cells.set(key, bucket);
                    }
                    bucket.push(entry);
                }
            }
        }

        queryAABB(minX, minZ, maxX, maxZ) {
            const minCx = Math.floor(minX / this.cellSize);
            const maxCx = Math.floor(maxX / this.cellSize);
            const minCz = Math.floor(minZ / this.cellSize);
            const maxCz = Math.floor(maxZ / this.cellSize);
            const seen = new Set();
            const result = [];

            for (let cx = minCx; cx <= maxCx; cx++) {
                for (let cz = minCz; cz <= maxCz; cz++) {
                    const bucket = this.cells.get(cx + ',' + cz);
                    if (!bucket) continue;
                    for (let i = 0; i < bucket.length; i++) {
                        const item = bucket[i];
                        if (seen.has(item)) continue;
                        seen.add(item);
                        const b = item.aabb;
                        if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
                            result.push(item);
                        }
                    }
                }
            }
            return result;
        }

        raycast(origin, direction, maxDistance) {
            const maxDist = maxDistance > 0 ? maxDistance : 1000.0;
            const ox = origin.x, oy = origin.y, oz = origin.z;
            const dx = direction.x, dy = direction.y, dz = direction.z;
            const endX = ox + dx * maxDist;
            const endZ = oz + dz * maxDist;

            const candidates = this.queryAABB(
                Math.min(ox, endX) - 2,
                Math.min(oz, endZ) - 2,
                Math.max(ox, endX) + 2,
                Math.max(oz, endZ) + 2
            );

            let closestHit = null;
            let bestT = maxDist;

            for (let i = 0; i < candidates.length; i++) {
                const item = candidates[i];
                if (!item.blocksBullets && !item.blocksMovement) continue;
                const b = item.aabb;

                let tmin = 0.0;
                let tmax = bestT;

                if (Math.abs(dx) < 1e-8) {
                    if (ox < b.minX || ox > b.maxX) continue;
                } else {
                    const invD = 1.0 / dx;
                    let t1 = (b.minX - ox) * invD;
                    let t2 = (b.maxX - ox) * invD;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (Math.abs(dy) < 1e-8) {
                    if (oy < b.minY || oy > b.maxY) continue;
                } else {
                    const invD = 1.0 / dy;
                    let t1 = (b.minY - oy) * invD;
                    let t2 = (b.maxY - oy) * invD;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (Math.abs(dz) < 1e-8) {
                    if (oz < b.minZ || oz > b.maxZ) continue;
                } else {
                    const invD = 1.0 / dz;
                    let t1 = (b.minZ - oz) * invD;
                    let t2 = (b.maxZ - oz) * invD;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (tmin >= 0 && tmin < bestT) {
                    bestT = tmin;
                    closestHit = {
                        distance: tmin,
                        point: { x: ox + dx * tmin, y: oy + dy * tmin, z: oz + dz * tmin },
                        collider: item
                    };
                }
            }

            return closestHit;
        }
    }

    class InstanceBatchCollector {
        constructor(THREE, disposables) {
            this.THREE = THREE;
            this.disposables = disposables;
            this.buckets = new Map();
            this._dummy = new THREE.Object3D();
        }

        addBox(matKey, material, x, centerY, z, w, h, d, rotY, rotX, colorHex) {
            const key = matKey + '|box';
            let bucket = this.buckets.get(key);
            if (!bucket) {
                const geo = new this.THREE.BoxGeometry(1, 1, 1);
                this.disposables.push(geo);
                bucket = {
                    geometry: geo,
                    material: material,
                    matrices: [],
                    colors: [],
                    hasColor: false
                };
                this.buckets.set(key, bucket);
            }

            this._dummy.position.set(x, centerY, z);
            this._dummy.rotation.set(rotX || 0, rotY || 0, 0);
            this._dummy.scale.set(w, h, d);
            this._dummy.updateMatrix();
            bucket.matrices.push(this._dummy.matrix.clone());

            if (typeof colorHex === 'number') {
                bucket.hasColor = true;
                bucket.colors.push(new this.THREE.Color(colorHex));
            } else {
                bucket.colors.push(null);
            }
        }

        addCylinder(matKey, material, x, centerY, z, radiusTop, radiusBottom, h, radialSegments, rotX, rotZ, rotY, colorHex) {
            const segs = radialSegments || 12;
            const ratioKey = Math.round((radiusTop / Math.max(1e-4, radiusBottom)) * 100);
            const key = matKey + '|cyl_' + segs + '_' + ratioKey;
            let bucket = this.buckets.get(key);
            if (!bucket) {
                const rTop = radiusBottom > 1e-4 ? (radiusTop / radiusBottom) : 0;
                const geo = new this.THREE.CylinderGeometry(rTop, 1.0, 1.0, segs);
                this.disposables.push(geo);
                bucket = {
                    geometry: geo,
                    material: material,
                    matrices: [],
                    colors: [],
                    hasColor: false
                };
                this.buckets.set(key, bucket);
            }

            this._dummy.position.set(x, centerY, z);
            this._dummy.rotation.set(rotX || 0, rotY || 0, rotZ || 0);
            const rScale = Math.max(radiusTop, radiusBottom);
            this._dummy.scale.set(rScale, h, rScale);
            this._dummy.updateMatrix();
            bucket.matrices.push(this._dummy.matrix.clone());

            if (typeof colorHex === 'number') {
                bucket.hasColor = true;
                bucket.colors.push(new this.THREE.Color(colorHex));
            } else {
                bucket.colors.push(null);
            }
        }

        flushToGroup(rootGroup) {
            const THREE = this.THREE;
            const defaultWhite = new THREE.Color(0xffffff);

            this.buckets.forEach((bucket, key) => {
                const count = bucket.matrices.length;
                if (count === 0) return;

                const instMesh = new THREE.InstancedMesh(bucket.geometry, bucket.material, count);
                instMesh.name = 'Batch_' + key;
                instMesh.castShadow = true;
                instMesh.receiveShadow = true;
                instMesh.frustumCulled = false;

                for (let i = 0; i < count; i++) {
                    instMesh.setMatrixAt(i, bucket.matrices[i]);
                    if (bucket.hasColor) {
                        instMesh.setColorAt(i, bucket.colors[i] || defaultWhite);
                    }
                }
                instMesh.instanceMatrix.needsUpdate = true;
                if (bucket.hasColor && instMesh.instanceColor) {
                    instMesh.instanceColor.needsUpdate = true;
                }
                rootGroup.add(instMesh);
            });

            this.buckets.clear();
        }
    }

    // ========================================================================
    // 6. 20 × 20 街區分區規劃器（400 個 100 × 100 區塊，與 09 號模組完全對齊）
    // ========================================================================

    function resolveBlockDistrict(gx, gz) {
        // [0] 全圖唯一核心地標：中央 2 × 2 區塊 (gx ∈ {9, 10}, gz ∈ {9, 10})
        if ((gx === 9 || gx === 10) && (gz === 9 || gz === 10)) {
            return DISTRICT_TYPES.CORE_LANDMARK;
        }

        // [6] 市政中心廣場：主幹道交匯節點及中央軸線門戶廣場
        const isViaductX = (gx === 4 || gx === 15);
        const isViaductZ = (gz === 4 || gz === 15);
        if (isViaductX && isViaductZ) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((gx === 9 || gx === 10) && (gz === 4 || gz === 7 || gz === 12 || gz === 15)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((gz === 9 || gz === 10) && (gx === 4 || gx === 7 || gx === 12 || gx === 15)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        // 外圍四角與四邊中點戰術防線廣場
        if ((gx === 0 || gx === 19) && (gz === 0 || gz === 9 || gz === 10 || gz === 19)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((gz === 0 || gz === 19) && (gx === 9 || gx === 10)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }

        // [5] 都市高架橋與立體交通樞紐網：沿 X = -500 (gx=4), X = +500 (gx=15), Z = -500 (gz=4), Z = +500 (gz=15)
        if (isViaductX || isViaductZ) {
            return DISTRICT_TYPES.VIADUCT_CORRIDOR;
        }

        // [4] 臨海自動化貨櫃港口與工業倉儲區：西側 gx ∈ [0..3]
        if (gx <= 3) {
            return DISTRICT_TYPES.CONTAINER_PORT;
        }

        // [1] 摩天商業金融區：中央地標四周環帶 gx ∈ [6..13], gz ∈ [6..13]
        if (gx >= 6 && gx <= 13 && gz >= 6 && gz <= 13) {
            return DISTRICT_TYPES.FINANCIAL_CBD;
        }

        // [3] 現代科技園區與退台式公寓：北側 gz <= 6
        if (gz <= 6) {
            return DISTRICT_TYPES.TECH_TERRACED;
        }

        // [2] 高密度商住混合區：東側與南側剩餘街區
        return DISTRICT_TYPES.MIXED_COMMERCIAL;
    }

    // ========================================================================
    // 7. 工程級建築模組建構器（嚴格執行四大 Architect Constraints）
    // ========================================================================

    class ArchitecturalBuildingBuilder {
        constructor(owner, materials, batch) {
            this.owner = owner;
            this.materials = materials;
            this.batch = batch;
            this.C = ARCHITECT_CONSTRAINTS;
        }

        /**
         * 約束 2：驗證多層平面遮罩的重力合法性：
         * 強制上層輪廓 100% 落在下層實體範圍內（只能內縮，絕不無端外凸）
         */
        sanitizeTierMasks(tierMasks) {
            const N = this.C.structuralCells;
            for (let t = 1; t < tierMasks.length; t++) {
                const lower = tierMasks[t - 1];
                const upper = tierMasks[t];
                for (let ix = 0; ix < N; ix++) {
                    for (let iz = 0; iz < N; iz++) {
                        if (upper[ix][iz] && !lower[ix][iz]) {
                            upper[ix][iz] = false;
                        }
                    }
                }
            }
            return tierMasks;
        }

        /**
         * 約束 2：若存在合法懸挑結構（Cantilever），自動在懸挑外緣節點生成落地鋼柱或斜撐支撐
         */
        addCantileverGroundSupports(idPrefix, blockOriginX, blockOriginZ, cantileverCells, supportHeight) {
            const M = this.C.moduleSize;
            const halfBuildable = this.C.buildableSize * 0.5;
            for (let i = 0; i < cantileverCells.length; i++) {
                const cell = cantileverCells[i];
                const wx = blockOriginX - halfBuildable + (cell.ix + 0.5) * M;
                const wz = blockOriginZ - halfBuildable + (cell.iz + 0.5) * M;

                // 巨型承重鋼柱落地支撐
                this.owner._registerElement({
                    id: idPrefix + '_cantilever_col_' + i,
                    kind: 'cantilever_support_column',
                    x: wx, z: wz,
                    width: 0.7, height: supportHeight, depth: 0.7,
                    baseY: 0.0,
                    matKey: 'dark_steel', material: this.materials.darkSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true
                });

                // 45 度斜撐鋼樑
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    wx, supportHeight - 1.4, wz + (cell.dirZ || 0) * 1.1,
                    0.32, 2.6, 0.32,
                    0, (cell.dirZ || 1) * 0.52
                );
            }
        }

        /**
         * 約束 1 & 4：標準化立面單元（4.0 寬 × floorH 高，外牆厚 0.4）：
         * - 'door': 正中央 1.2 × 2.2 門洞，底部嚴格貼齊樓板
         * - 'window': 離地 1.0 處 2.4 × 1.8 窗洞 + 金屬窗框 + 雙層玻璃
         * - 'curtain': 現代玻璃帷幕牆單元 + 樓板防火裙牆
         * - 'shopfront': 商住底層挑高 4.2 臨街商鋪（捲簾門/玻璃櫥窗/統一店招雨棚）
         * - 'solid': 0.4 厚實心混凝土外牆
         */
        buildFacadeModule(idPrefix, cx, baseY, cz, axis, floorH, wallMatKey, wallMat, facadeType, hasGlassCollider) {
            const M = this.C.moduleSize;        // 4.0
            const T = this.C.wallThickness;     // 0.4
            const alongX = (axis === 'x');      // true: 牆沿 X 軸延伸 (法線 ±Z); false: 牆沿 Z 軸延伸 (法線 ±X)

            const addWallSeg = (suffix, offsetAlong, segBaseY, segLen, segH, customMatKey, customMat, solid) => {
                if (segLen <= 0.02 || segH <= 0.02) return;
                const wx = alongX ? (cx + offsetAlong) : cx;
                const wz = alongX ? cz : (cz + offsetAlong);
                const w = alongX ? segLen : T;
                const d = alongX ? T : segLen;

                if (solid) {
                    this.owner._registerElement({
                        id: idPrefix + '_' + suffix,
                        kind: 'exterior_wall',
                        x: wx, z: wz,
                        width: w, height: segH, depth: d,
                        baseY: segBaseY,
                        matKey: customMatKey || wallMatKey,
                        material: customMat || wallMat,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: true
                    });
                } else {
                    this.batch.addBox(
                        customMatKey || wallMatKey,
                        customMat || wallMat,
                        wx, segBaseY + segH * 0.5, wz,
                        w, segH, d
                    );
                }
            };

            if (facadeType === 'door') {
                // 門洞：正中央寬 1.2 × 高 2.2，兩側牆墩各 (4.0 - 1.2)/2 = 1.4，上方過樑 2.2 ~ floorH
                const pierW = (M - this.C.doorWidth) * 0.5; // 1.4
                const headerH = floorH - this.C.doorHeight;
                addWallSeg('pier_l', -(this.C.doorWidth * 0.5 + pierW * 0.5), baseY, pierW, this.C.doorHeight, null, null, true);
                addWallSeg('pier_r', +(this.C.doorWidth * 0.5 + pierW * 0.5), baseY, pierW, this.C.doorHeight, null, null, true);
                addWallSeg('lintel', 0, baseY + this.C.doorHeight, M, headerH, null, null, true);

                // 金屬門框
                const frameOffset = this.C.doorWidth * 0.5 + 0.04;
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    alongX ? cx - frameOffset : cx, baseY + this.C.doorHeight * 0.5, alongX ? cz : cz - frameOffset,
                    alongX ? 0.08 : T + 0.06, this.C.doorHeight, alongX ? T + 0.06 : 0.08
                );
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    alongX ? cx + frameOffset : cx, baseY + this.C.doorHeight * 0.5, alongX ? cz : cz + frameOffset,
                    alongX ? 0.08 : T + 0.06, this.C.doorHeight, alongX ? T + 0.06 : 0.08
                );
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    cx, baseY + this.C.doorHeight + 0.04, cz,
                    alongX ? this.C.doorWidth + 0.16 : T + 0.06, 0.08, alongX ? T + 0.06 : this.C.doorWidth + 0.16
                );
                return;
            }

            if (facadeType === 'window') {
                // 窗戶：離地 1.0，寬 2.4 × 高 1.8（頂部 2.8），兩側牆墩各 0.8
                const sillH = this.C.windowSillY;             // 1.0
                const winW = this.C.windowWidth;            // 2.4
                const winH = this.C.windowHeight;           // 1.8
                const pierW = (M - winW) * 0.5;             // 0.8
                const headBase = sillH + winH;              // 2.8
                const headH = Math.max(0.2, floorH - headBase);

                // 窗台下方實牆（可作半身掩體）
                addWallSeg('sill', 0, baseY, M, sillH, null, null, true);
                // 兩側實牆
                addWallSeg('wpier_l', -(winW * 0.5 + pierW * 0.5), baseY + sillH, pierW, winH, null, null, true);
                addWallSeg('wpier_r', +(winW * 0.5 + pierW * 0.5), baseY + sillH, pierW, winH, null, null, true);
                // 窗楣實牆
                addWallSeg('whead', 0, baseY + headBase, M, headH, null, null, true);

                // 金屬窗框與玻璃（不阻擋子彈穿透，呈現真實窗框與玻璃厚度）
                const glassW = alongX ? winW : 0.06;
                const glassD = alongX ? 0.06 : winW;
                this.batch.addBox(
                    'tinted_glass', this.materials.tintedGlass,
                    cx, baseY + sillH + winH * 0.5, cz,
                    glassW, winH - 0.12, glassD
                );
                // 上下窗框橫梁與中央豎向窗梃
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    cx, baseY + sillH + 0.04, cz,
                    alongX ? winW : T + 0.04, 0.08, alongX ? T + 0.04 : winW
                );
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    cx, baseY + headBase - 0.04, cz,
                    alongX ? winW : T + 0.04, 0.08, alongX ? T + 0.04 : winW
                );
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    cx, baseY + sillH + winH * 0.5, cz,
                    alongX ? 0.08 : T + 0.04, winH, alongX ? T + 0.04 : 0.08
                );
                return;
            }

            if (facadeType === 'shopfront') {
                // 商住區底層挑高 4.2 臨街商鋪：左側玻璃櫥窗 + 右側店鋪入口 + 捲簾門箱 + 統一店招雨棚
                addWallSeg('shop_head', 0, baseY + 2.8, M, floorH - 2.8, null, null, true);
                addWallSeg('shop_sill', -0.7, baseY, 2.2, 0.7, null, null, true);
                this.batch.addBox(
                    'tinted_glass', this.materials.tintedGlass,
                    alongX ? cx - 0.7 : cx, baseY + 1.75, alongX ? cz : cz - 0.7,
                    alongX ? 2.1 : 0.08, 2.1, alongX ? 0.08 : 2.1
                );
                // 捲簾門箱體
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    alongX ? cx + 1.1 : cx, baseY + 2.55, alongX ? cz : cz + 1.1,
                    alongX ? 1.2 : 0.36, 0.36, alongX ? 0.36 : 1.2
                );
                // 統一高度店招雨棚（離地 3.1m，外挑 1.0m）
                this.batch.addBox(
                    'sign_canopy', this.materials.signCanopy,
                    cx, baseY + 3.1, cz,
                    alongX ? M : 1.3, 0.36, alongX ? 1.3 : M
                );
                return;
            }

            if (facadeType === 'curtain') {
                // 工業級玻璃帷幕模組（外層幕牆 + 內層樓板防火裙牆）
                addWallSeg('spandrel', 0, baseY, M, 0.9, 'dark_steel', this.materials.darkSteel, true);
                const curW = alongX ? M : 0.16;
                const curD = alongX ? 0.16 : M;
                if (hasGlassCollider) {
                    this.owner._registerElement({
                        id: idPrefix + '_curtain',
                        kind: 'curtain_wall',
                        x: cx, z: cz,
                        width: curW, height: floorH - 0.9, depth: curD,
                        baseY: baseY + 0.9,
                        matKey: wallMatKey, material: wallMat,
                        surfaceType: 'glass',
                        blocksMovement: true, blocksBullets: false
                    });
                } else {
                    this.batch.addBox(
                        wallMatKey, wallMat,
                        cx, baseY + 0.9 + (floorH - 0.9) * 0.5, cz,
                        curW, floorH - 0.9, curD
                    );
                }
                return;
            }

            // 'solid' 實心結構牆
            addWallSeg('solid', 0, baseY, M, floorH, null, null, true);
        }

        /**
         * 約束 3：建構 8 × 8 單位（2 × 2 結構格）垂直貫通核心筒（Core）：
         * 從 1 樓筆直貫通到天台，內含雙跑剪刀式樓梯（階高 0.2、階深 0.3）與雙電梯井
         */
        buildVerticalCore(idPrefix, coreCenterX, coreCenterZ, numFloors, firstFloorHeight, stdFloorHeight, hasRoofAccess) {
            const C = this.C;
            const coreSize = C.coreCells * C.moduleSize; // 8.0 × 8.0
            const halfCore = coreSize * 0.5;             // 4.0
            const wallT = C.wallThickness;               // 0.4

            let currentY = 0.0;
            for (let f = 0; f < numFloors; f++) {
                const fh = (f === 0) ? firstFloorHeight : stdFloorHeight;
                const fPrefix = idPrefix + '_core_f' + f;

                // 核心筒四隅 0.6 × 0.6 鋼筋混凝土承重柱
                const colOffset = halfCore - C.columnSize * 0.5;
                const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
                for (let c = 0; c < 4; c++) {
                    this.batch.addBox(
                        'concrete_dark', this.materials.concreteDark,
                        coreCenterX + corners[c][0] * colOffset,
                        currentY + fh * 0.5,
                        coreCenterZ + corners[c][1] * colOffset,
                        C.columnSize, fh, C.columnSize
                    );
                }

                // 核心筒外圍剪力牆：南側設 1.2 × 2.2 標準防火門洞連通樓層走廊
                this.buildFacadeModule(fPrefix + '_n1', coreCenterX - 2.0, currentY, coreCenterZ - halfCore, 'x', fh, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(fPrefix + '_n2', coreCenterX + 2.0, currentY, coreCenterZ - halfCore, 'x', fh, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(fPrefix + '_s1', coreCenterX - 2.0, currentY, coreCenterZ + halfCore, 'x', fh, 'concrete', this.materials.concrete, 'door', false);
                this.buildFacadeModule(fPrefix + '_s2', coreCenterX + 2.0, currentY, coreCenterZ + halfCore, 'x', fh, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(fPrefix + '_w1', coreCenterX - halfCore, currentY, coreCenterZ - 2.0, 'z', fh, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(fPrefix + '_w2', coreCenterX - halfCore, currentY, coreCenterZ + 2.0, 'z', fh, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(fPrefix + '_e1', coreCenterX + halfCore, currentY, coreCenterZ - 2.0, 'z', fh, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(fPrefix + '_e2', coreCenterX + halfCore, currentY, coreCenterZ + 2.0, 'z', fh, 'concrete', this.materials.concrete, 'solid', false);

                // 西半部（x ∈ [-3.6, 0.0]）：雙跑剪刀式樓梯（階高 0.2、階深 0.3）
                const totalSteps = Math.round(fh / C.stairStepRise); // 3.6->18階, 4.2->21階
                const halfSteps = Math.floor(totalSteps * 0.5);
                const midY = currentY + halfSteps * C.stairStepRise;
                const run1Len = halfSteps * C.stairStepRun;
                const run2Steps = totalSteps - halfSteps;
                const run2Len = run2Steps * C.stairStepRun;

                // 第一跑梯段（由南向北爬升至中間休息平台）
                const flight1X = coreCenterX - 2.55;
                const flight1ZStart = coreCenterZ + 1.6;
                for (let s = 0; s < halfSteps; s++) {
                    const stepTopY = currentY + (s + 1) * C.stairStepRise;
                    const stepZ = flight1ZStart - (s + 0.5) * C.stairStepRun;
                    this.batch.addBox(
                        'concrete', this.materials.concrete,
                        flight1X, currentY + (stepTopY - currentY) * 0.5, stepZ,
                        1.45, stepTopY - currentY, C.stairStepRun
                    );
                }
                // 第一跑連續可走斜坡碰撞體（保證玩家與 AI 順暢上樓不卡腳）
                const slope1Angle = Math.atan2(midY - currentY, run1Len);
                this.owner._registerElement({
                    id: fPrefix + '_stair_ramp1',
                    kind: 'core_stair_ramp',
                    x: flight1X,
                    z: flight1ZStart - run1Len * 0.5,
                    width: 1.45,
                    height: 0.24,
                    depth: Math.hypot(run1Len, midY - currentY),
                    baseY: (currentY + midY) * 0.5 - 0.12,
                    rotX: slope1Angle,
                    matKey: 'concrete', material: this.materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true,
                    skipVisual: true,
                    ramp: {
                        axis: 'z',
                        start: flight1ZStart,
                        end: flight1ZStart - run1Len,
                        startY: currentY,
                        endY: midY
                    }
                });

                // 中間休息平台（北側 z ∈ [-3.6, -2.0]）
                this.owner._registerElement({
                    id: fPrefix + '_mid_landing',
                    kind: 'core_landing',
                    x: coreCenterX - 1.8, z: coreCenterZ - 2.8,
                    width: 3.4, height: 0.25, depth: 1.6,
                    baseY: midY - 0.25,
                    matKey: 'concrete', material: this.materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });

                // 第二跑梯段（180° 轉向，由北向南爬升至上層樓板）
                const flight2X = coreCenterX - 0.95;
                const flight2ZStart = coreCenterZ - 2.0;
                for (let s = 0; s < run2Steps; s++) {
                    const stepTopY = midY + (s + 1) * C.stairStepRise;
                    const stepZ = flight2ZStart + (s + 0.5) * C.stairStepRun;
                    this.batch.addBox(
                        'concrete', this.materials.concrete,
                        flight2X, midY + (stepTopY - midY) * 0.5, stepZ,
                        1.45, stepTopY - midY, C.stairStepRun
                    );
                }
                const slope2Angle = -Math.atan2((currentY + fh) - midY, run2Len);
                this.owner._registerElement({
                    id: fPrefix + '_stair_ramp2',
                    kind: 'core_stair_ramp',
                    x: flight2X,
                    z: flight2ZStart + run2Len * 0.5,
                    width: 1.45,
                    height: 0.24,
                    depth: Math.hypot(run2Len, (currentY + fh) - midY),
                    baseY: (midY + currentY + fh) * 0.5 - 0.12,
                    rotX: slope2Angle,
                    matKey: 'concrete', material: this.materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true,
                    skipVisual: true,
                    ramp: {
                        axis: 'z',
                        start: flight2ZStart,
                        end: flight2ZStart + run2Len,
                        startY: midY,
                        endY: currentY + fh
                    }
                });

                // 東半部（x ∈ [0.2, 3.6]）：雙電梯井剪力牆與不鏽鋼電梯門框
                this.batch.addBox(
                    'concrete', this.materials.concrete,
                    coreCenterX + 0.15, currentY + fh * 0.5, coreCenterZ,
                    wallT, fh, coreSize - 1.2
                );
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    coreCenterX + 2.0, currentY + 1.1, coreCenterZ + 1.2,
                    1.4, 2.2, 0.18
                );
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    coreCenterX + 2.0, currentY + 1.1, coreCenterZ - 1.2,
                    1.4, 2.2, 0.18
                );

                currentY += fh;
            }

            // 頂樓天台核心筒出入口機房（Penthouse Bulkhead，含標準 1.2 × 2.2 出口門）
            if (hasRoofAccess) {
                const bhH = 3.2;
                this.buildFacadeModule(idPrefix + '_roof_bh_n1', coreCenterX - 2.0, currentY, coreCenterZ - halfCore, 'x', bhH, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_n2', coreCenterX + 2.0, currentY, coreCenterZ - halfCore, 'x', bhH, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_s1', coreCenterX - 2.0, currentY, coreCenterZ + halfCore, 'x', bhH, 'concrete', this.materials.concrete, 'door', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_s2', coreCenterX + 2.0, currentY, coreCenterZ + halfCore, 'x', bhH, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_w1', coreCenterX - halfCore, currentY, coreCenterZ - 2.0, 'z', bhH, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_w2', coreCenterX - halfCore, currentY, coreCenterZ + 2.0, 'z', bhH, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_e1', coreCenterX + halfCore, currentY, coreCenterZ - 2.0, 'z', bhH, 'concrete', this.materials.concrete, 'solid', false);
                this.buildFacadeModule(idPrefix + '_roof_bh_e2', coreCenterX + halfCore, currentY, coreCenterZ + 2.0, 'z', bhH, 'concrete', this.materials.concrete, 'solid', false);

                // 機房屋頂蓋板
                this.owner._registerElement({
                    id: idPrefix + '_roof_bh_cap',
                    kind: 'roof_slab',
                    x: coreCenterX, z: coreCenterZ,
                    width: coreSize + 0.4, height: 0.35, depth: coreSize + 0.4,
                    baseY: currentY + bhH,
                    matKey: 'concrete', material: this.materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });
            }

            return currentY;
        }

        /**
         * 根據 17 × 17 結構格布林遮罩，沿 4.0 軸線生成外牆、標準開孔、0.6×0.6 轉角承重柱與樓板
         */
        buildGridFloorVolume(opts) {
            const C = this.C;
            const M = C.moduleSize;
            const N = C.structuralCells;
            const mask = opts.mask;
            const originX = opts.blockOriginX - C.buildableSize * 0.5;
            const originZ = opts.blockOriginZ - C.buildableSize * 0.5;
            const baseY = opts.baseY;
            const fh = opts.floorHeight;
            const coreMinIx = opts.coreIx;
            const coreMinIz = opts.coreIz;

            // 1. 生成該層樓板（按連續 X 條帶合併減少碰撞盒數量；核心筒區域留出樓梯天井開口）
            for (let iz = 0; iz < N; iz++) {
                let runStart = -1;
                for (let ix = 0; ix <= N; ix++) {
                    const isCoreStairVoid = !opts.isGroundFloor &&
                        (ix >= coreMinIx && ix < coreMinIx + 1) &&
                        (iz >= coreMinIz && iz < coreMinIz + C.coreCells);
                    const active = (ix < N) && mask[ix][iz] && !isCoreStairVoid;
                    if (active && runStart < 0) {
                        runStart = ix;
                    } else if (!active && runStart >= 0) {
                        const runLen = ix - runStart;
                        const slabW = runLen * M;
                        const slabCx = originX + (runStart + runLen * 0.5) * M;
                        const slabCz = originZ + (iz + 0.5) * M;
                        this.owner._registerElement({
                            id: opts.idPrefix + '_slab_' + iz + '_' + runStart,
                            kind: 'floor_slab',
                            x: slabCx, z: slabCz,
                            width: slabW, height: 0.32, depth: M,
                            baseY: baseY - 0.32,
                            matKey: 'concrete', material: this.materials.concrete,
                            surfaceType: 'concrete',
                            blocksMovement: true, blocksBullets: true
                        });
                        runStart = -1;
                    }
                }
            }

            // 2. 沿 4.0 網格邊界生成外牆單元與 0.6 × 0.6 鋼筋混凝土轉角承重柱
            const placedColumns = new Set();
            const addCornerCol = (gxNode, gzNode) => {
                const key = gxNode + ',' + gzNode;
                if (placedColumns.has(key)) return;
                placedColumns.add(key);
                const px = originX + gxNode * M;
                const pz = originZ + gzNode * M;
                this.batch.addBox(
                    'concrete_dark', this.materials.concreteDark,
                    px, baseY + fh * 0.5, pz,
                    C.columnSize, fh, C.columnSize
                );
            };

            for (let ix = 0; ix < N; ix++) {
                for (let iz = 0; iz < N; iz++) {
                    if (!mask[ix][iz]) continue;
                    const cellCx = originX + (ix + 0.5) * M;
                    const cellCz = originZ + (iz + 0.5) * M;

                    const isCoreCell = (ix >= coreMinIx && ix < coreMinIx + C.coreCells &&
                                        iz >= coreMinIz && iz < coreMinIz + C.coreCells);

                    // 北側邊界 (iz - 1 無實體)
                    if (iz === 0 || !mask[ix][iz - 1]) {
                        const fType = (opts.isGroundFloor && ix === opts.doorIx && iz === opts.doorIzNorth)
                            ? 'door' : opts.facadeStyle;
                        this.buildFacadeModule(
                            opts.idPrefix + '_fn_' + ix + '_' + iz,
                            cellCx, baseY, originZ + iz * M,
                            'x', fh, opts.wallMatKey, opts.wallMat, fType, opts.hasGlassCollider
                        );
                        addCornerCol(ix, iz);
                        addCornerCol(ix + 1, iz);
                    }

                    // 南側邊界 (iz + 1 無實體)
                    if (iz === N - 1 || !mask[ix][iz + 1]) {
                        const fType = (opts.isGroundFloor && ix === opts.doorIx && iz === opts.doorIzSouth)
                            ? 'door' : opts.facadeStyle;
                        this.buildFacadeModule(
                            opts.idPrefix + '_fs_' + ix + '_' + iz,
                            cellCx, baseY, originZ + (iz + 1) * M,
                            'x', fh, opts.wallMatKey, opts.wallMat, fType, opts.hasGlassCollider
                        );
                        addCornerCol(ix, iz + 1);
                        addCornerCol(ix + 1, iz + 1);
                    }

                    // 西側邊界 (ix - 1 無實體)
                    if (ix === 0 || !mask[ix - 1][iz]) {
                        this.buildFacadeModule(
                            opts.idPrefix + '_fw_' + ix + '_' + iz,
                            originX + ix * M, baseY, cellCz,
                            'z', fh, opts.wallMatKey, opts.wallMat, opts.facadeStyle, opts.hasGlassCollider
                        );
                        addCornerCol(ix, iz);
                        addCornerCol(ix, iz + 1);
                    }

                    // 東側邊界 (ix + 1 無實體)
                    if (ix === N - 1 || !mask[ix + 1][iz]) {
                        this.buildFacadeModule(
                            opts.idPrefix + '_fe_' + ix + '_' + iz,
                            originX + (ix + 1) * M, baseY, cellCz,
                            'z', fh, opts.wallMatKey, opts.wallMat, opts.facadeStyle, opts.hasGlassCollider
                        );
                        addCornerCol(ix + 1, iz);
                        addCornerCol(ix + 1, iz + 1);
                    }

                    // 退台露台自動 1.1m 鋼化玻璃護欄（若為上層退縮露出的下層屋頂）
                    if (opts.addTerraceRailings && !isCoreCell && opts.lowerMask) {
                        const railH = C.glassRailHeight;
                        if (iz > 0 && !mask[ix][iz - 1] && opts.lowerMask[ix][iz - 1]) {
                            this.owner._registerElement({
                                id: opts.idPrefix + '_rail_n_' + ix + '_' + iz,
                                kind: 'terrace_glass_rail',
                                x: cellCx, z: originZ + iz * M - 0.15,
                                width: M, height: railH, depth: 0.12,
                                baseY: baseY,
                                matKey: 'tinted_glass', material: this.materials.tintedGlass,
                                surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                            });
                        }
                        if (iz < N - 1 && !mask[ix][iz + 1] && opts.lowerMask[ix][iz + 1]) {
                            this.owner._registerElement({
                                id: opts.idPrefix + '_rail_s_' + ix + '_' + iz,
                                kind: 'terrace_glass_rail',
                                x: cellCx, z: originZ + (iz + 1) * M + 0.15,
                                width: M, height: railH, depth: 0.12,
                                baseY: baseY,
                                matKey: 'tinted_glass', material: this.materials.tintedGlass,
                                surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                            });
                        }
                        if (ix > 0 && !mask[ix - 1][iz] && opts.lowerMask[ix - 1][iz]) {
                            this.owner._registerElement({
                                id: opts.idPrefix + '_rail_w_' + ix + '_' + iz,
                                kind: 'terrace_glass_rail',
                                x: originX + ix * M - 0.15, z: cellCz,
                                width: 0.12, height: railH, depth: M,
                                baseY: baseY,
                                matKey: 'tinted_glass', material: this.materials.tintedGlass,
                                surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                            });
                        }
                        if (ix < N - 1 && !mask[ix + 1][iz] && opts.lowerMask[ix + 1][iz]) {
                            this.owner._registerElement({
                                id: opts.idPrefix + '_rail_e_' + ix + '_' + iz,
                                kind: 'terrace_glass_rail',
                                x: originX + (ix + 1) * M + 0.15, z: cellCz,
                                width: 0.12, height: railH, depth: M,
                                baseY: baseY,
                                matKey: 'tinted_glass', material: this.materials.tintedGlass,
                                surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                            });
                        }
                    }
                }
            }
        }

        /**
         * 建構平頂天台（頂層樓板 + 四周 1.2m 混凝土女兒牆 + 選配直升機停機坪 / HVAC 空調機組 / 通訊天線）
         */
        buildRooftopWithParapet(opts) {
            const C = this.C;
            const M = C.moduleSize;
            const N = C.structuralCells;
            const mask = opts.mask;
            const originX = opts.blockOriginX - C.buildableSize * 0.5;
            const originZ = opts.blockOriginZ - C.buildableSize * 0.5;
            const roofY = opts.roofY;
            const parapetH = C.parapetHeight; // 1.2
            const coreMinIx = opts.coreIx;
            const coreMinIz = opts.coreIz;

            // 1. 屋頂樓板（核心筒樓梯間保留上天台出口）
            for (let iz = 0; iz < N; iz++) {
                let runStart = -1;
                for (let ix = 0; ix <= N; ix++) {
                    const isStairHole = (ix === coreMinIx) && (iz >= coreMinIz && iz < coreMinIz + C.coreCells);
                    const active = (ix < N) && mask[ix][iz] && !isStairHole;
                    if (active && runStart < 0) {
                        runStart = ix;
                    } else if (!active && runStart >= 0) {
                        const runLen = ix - runStart;
                        this.owner._registerElement({
                            id: opts.idPrefix + '_roofslab_' + iz + '_' + runStart,
                            kind: 'roof_slab',
                            x: originX + (runStart + runLen * 0.5) * M,
                            z: originZ + (iz + 0.5) * M,
                            width: runLen * M, height: 0.35, depth: M,
                            baseY: roofY - 0.35,
                            matKey: 'concrete', material: this.materials.concrete,
                            surfaceType: 'concrete',
                            blocksMovement: true, blocksBullets: true
                        });
                        runStart = -1;
                    }
                }
            }

            // 2. 四周 1.2m 混凝土女兒牆
            for (let ix = 0; ix < N; ix++) {
                for (let iz = 0; iz < N; iz++) {
                    if (!mask[ix][iz]) continue;
                    const cx = originX + (ix + 0.5) * M;
                    const cz = originZ + (iz + 0.5) * M;
                    if (iz === 0 || !mask[ix][iz - 1]) {
                        this.owner._registerElement({
                            id: opts.idPrefix + '_parapet_n_' + ix + '_' + iz,
                            kind: 'roof_parapet',
                            x: cx, z: originZ + iz * M + 0.2,
                            width: M, height: parapetH, depth: 0.4,
                            baseY: roofY,
                            matKey: 'concrete', material: this.materials.concrete,
                            surfaceType: 'concrete', blocksMovement: true, blocksBullets: true
                        });
                    }
                    if (iz === N - 1 || !mask[ix][iz + 1]) {
                        this.owner._registerElement({
                            id: opts.idPrefix + '_parapet_s_' + ix + '_' + iz,
                            kind: 'roof_parapet',
                            x: cx, z: originZ + (iz + 1) * M - 0.2,
                            width: M, height: parapetH, depth: 0.4,
                            baseY: roofY,
                            matKey: 'concrete', material: this.materials.concrete,
                            surfaceType: 'concrete', blocksMovement: true, blocksBullets: true
                        });
                    }
                    if (ix === 0 || !mask[ix - 1][iz]) {
                        this.owner._registerElement({
                            id: opts.idPrefix + '_parapet_w_' + ix + '_' + iz,
                            kind: 'roof_parapet',
                            x: originX + ix * M + 0.2, z: cz,
                            width: 0.4, height: parapetH, depth: M,
                            baseY: roofY,
                            matKey: 'concrete', material: this.materials.concrete,
                            surfaceType: 'concrete', blocksMovement: true, blocksBullets: true
                        });
                    }
                    if (ix === N - 1 || !mask[ix + 1][iz]) {
                        this.owner._registerElement({
                            id: opts.idPrefix + '_parapet_e_' + ix + '_' + iz,
                            kind: 'roof_parapet',
                            x: originX + (ix + 1) * M - 0.2, z: cz,
                            width: 0.4, height: parapetH, depth: M,
                            baseY: roofY,
                            matKey: 'concrete', material: this.materials.concrete,
                            surfaceType: 'concrete', blocksMovement: true, blocksBullets: true
                        });
                    }
                }
            }

            // 3. 屋頂 HVAC 空調機組與通訊天線塔
            if (opts.hasHvac) {
                const hx = opts.hvacX !== undefined ? opts.hvacX : (opts.blockOriginX + 12.0);
                const hz = opts.hvacZ !== undefined ? opts.hvacZ : (opts.blockOriginZ - 12.0);
                this.owner._registerElement({
                    id: opts.idPrefix + '_hvac_1',
                    kind: 'rooftop_hvac',
                    x: hx, z: hz,
                    width: 4.4, height: 1.8, depth: 2.8,
                    baseY: roofY,
                    matKey: 'dark_steel', material: this.materials.darkSteel,
                    surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                });
                this.batch.addBox(
                    'concrete_dark', this.materials.concreteDark,
                    hx + 5.2, roofY + 0.75, hz,
                    3.2, 1.5, 2.4
                );
            }

            if (opts.hasHelipad) {
                const px = opts.helipadX !== undefined ? opts.helipadX : (opts.blockOriginX - 10.0);
                const pz = opts.helipadZ !== undefined ? opts.helipadZ : (opts.blockOriginZ + 10.0);
                this.owner._registerElement({
                    id: opts.idPrefix + '_helipad',
                    kind: 'rooftop_helipad',
                    x: px, z: pz,
                    width: 16.0, height: 0.24, depth: 16.0,
                    baseY: roofY,
                    matKey: 'helipad_pad', material: this.materials.helipadPad,
                    surfaceType: 'concrete', blocksMovement: true, blocksBullets: true
                });
                // 四角紅色航空防撞燈
                const offsets = [[-7.6, -7.6], [7.6, -7.6], [-7.6, 7.6], [7.6, 7.6]];
                for (let k = 0; k < 4; k++) {
                    this.batch.addBox(
                        'beacon_red', this.materials.beaconRed,
                        px + offsets[k][0], roofY + 0.36, pz + offsets[k][1],
                        0.32, 0.24, 0.32
                    );
                }
            }

            if (opts.hasAntenna) {
                const ax = opts.blockOriginX + 16.0;
                const az = opts.blockOriginZ + 16.0;
                this.batch.addCylinder(
                    'dark_steel', this.materials.darkSteel,
                    ax, roofY + 6.0, az,
                    0.08, 0.35, 12.0, 8
                );
                this.batch.addBox(
                    'beacon_red', this.materials.beaconRed,
                    ax, roofY + 12.2, az,
                    0.35, 0.35, 0.35
                );
            }
        }
    }

    // ========================================================================
    // ========================================================================
    // 7B. 五大戰術訓練場與原創小型戰術地圖規格表（與 09_map_terrain_ground.js 100% 對齊）
    // ========================================================================

    const TACTICAL_MAP_SPECS = Object.freeze({
        firing_range: Object.freeze({
            id: 'firing_range',
            codeName: 'BLACK_OPS_TACTICAL_RANGE',
            title: '黑色行動戰術評估靶場',
            width: 60.0,
            depth: 80.0,
            gridX: 6,
            gridZ: 8,
            cellSize: 10.0,
            ceilingY: 7.2,
            wallThickness: 0.4,
            playerSpawn: Object.freeze({ x: 10.0, y: 0.0, z: 6.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'firing_range', 'black_ops_tactical_range', 'black_ops_range',
                'tactical_range', 'tactical_evaluation_range'
            ])
        }),
        zero_degree_server_vault: Object.freeze({
            id: 'zero_degree_server_vault',
            codeName: 'ZERO_DEGREE_SERVER_VAULT',
            title: '極地數據中心：零度伺服器機房',
            width: 100.0,
            depth: 100.0,
            gridX: 10,
            gridZ: 10,
            cellSize: 10.0,
            ceilingY: 7.2,
            mezzanineY: 3.6,
            playerSpawn: Object.freeze({ x: 50.0, y: 0.0, z: 6.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'zero_degree_server_vault', 'tactical_depot', 'server_vault',
                'arctic_data_center', 'polar_datacenter'
            ])
        }),
        pier_24_rain_terminal: Object.freeze({
            id: 'pier_24_rain_terminal',
            codeName: 'PIER_24_RAIN_TERMINAL',
            title: '暴雨貨運站：24號高架月台',
            width: 120.0,
            depth: 90.0,
            gridX: 12,
            gridZ: 9,
            cellSize: 10.0,
            platformY: 1.2,
            playerSpawn: Object.freeze({ x: 6.0, y: 0.0, z: 45.0, yaw: -Math.PI * 0.5 }),
            aliases: Object.freeze([
                'pier_24_rain_terminal', 'pier_24', 'rain_terminal', 'cargo_terminal'
            ])
        }),
        midnight_broadcast_studio: Object.freeze({
            id: 'midnight_broadcast_studio',
            codeName: 'MIDNIGHT_BROADCAST_STUDIO',
            title: '廢棄電視台演播廳：午夜頻道',
            width: 110.0,
            depth: 110.0,
            gridX: 11,
            gridZ: 11,
            cellSize: 10.0,
            ceilingY: 7.2,
            controlRoomY: 3.6,
            playerSpawn: Object.freeze({ x: 55.0, y: 0.0, z: 12.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'midnight_broadcast_studio', 'broadcast_studio', 'midnight_channel', 'tv_studio'
            ])
        }),
        outpost_lone_wolf: Object.freeze({
            id: 'outpost_lone_wolf',
            codeName: 'OUTPOST_LONE_WOLF',
            title: '沙漠前線雷達哨站：孤狼陣地',
            width: 130.0,
            depth: 130.0,
            gridX: 13,
            gridZ: 13,
            cellSize: 10.0,
            playerSpawn: Object.freeze({ x: 65.0, y: 0.0, z: 8.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'outpost_lone_wolf', 'outpost_ridge', 'lone_wolf',
                'radar_outpost', 'desert_radar_outpost'
            ])
        })
    });

    function resolveTacticalMapSpec(mapId) {
        if (!mapId || typeof mapId !== 'string') return null;
        const normalized = mapId.trim().toLowerCase();
        const keys = Object.keys(TACTICAL_MAP_SPECS);
        for (let i = 0; i < keys.length; i++) {
            const spec = TACTICAL_MAP_SPECS[keys[i]];
            if (spec.id === normalized || spec.aliases.indexOf(normalized) !== -1) {
                return spec;
            }
        }
        return null;
    }

    // 8. MapBuildings 主類別
    // ========================================================================

    class MapBuildings {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_industrial_2000';

            this.rootGroup = null;
            this.buildings = [];
            this.registeredColliderIds = [];
            this.spatialGrid = new SpatialColliderGrid(BATTLEFIELD_BOUNDS.spatialCellSize);
            this.westHeightmap = new WestHillHeightmap();

            this.spawnPoints = [];
            this._blockRegistry = [];
            this._disposables = [];
            this._unsubscribers = [];
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') {
                const spec = resolveTacticalMapSpec(optsMapId);
                return spec ? spec.id : optsMapId;
            }
            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (stateMap && typeof stateMap === 'string') {
                    const spec = resolveTacticalMapSpec(stateMap);
                    if (spec) return spec.id;
                    if (stateMap === 'warzone_ruined_street_legacy') return 'warzone_ruined_street_legacy';
                    return stateMap;
                }
                if (isRange) return 'firing_range';
            }
            return 'firing_range';
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('10_map_buildings.js 需要 THREE 全域物件');
            }
            const opts = options || {};
            this.scene = opts.scene
                || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene())
                || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.textureFactory = opts.pbrFactory || opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('10_map_buildings.js 找不到有效的 Three.js Scene');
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
                this.textureFactory = opts.pbrFactory || opts.textureFactory;
            }

            this.currentMapId = nextId;
            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'MapBuildings_' + this.currentMapId;
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildBlackOpsTacticalRange();
            } else if (this.currentMapId === 'zero_degree_server_vault') {
                this._buildZeroDegreeServerVault();
            } else if (this.currentMapId === 'pier_24_rain_terminal') {
                this._buildPier24RainTerminal();
            } else if (this.currentMapId === 'midnight_broadcast_studio') {
                this._buildMidnightBroadcastStudio();
            } else if (this.currentMapId === 'outpost_lone_wolf') {
                this._buildOutpostLoneWolf();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this._buildWarzoneRuinedStreet();
            } else {
                this._buildProceduralUrbanBattlefield();
            }

            this._registerColliders();
            return this;
        }

        _bindEvents() {
            if (!EventBus) return;
            if (Events.GAME_RESET) {
                this._unsubscribers.push(EventBus.on(Events.GAME_RESET, () => {
                    this.setMap(this._resolveMapId(null));
                }));
            }
            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.STATE_CHANGED, (payload) => {
                    if (!payload) return;
                    if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                        const nextId = this._resolveMapId(null);
                        if (nextId !== this.currentMapId) {
                            this.setMap(nextId);
                        }
                    }
                }));
            }
        }

        _getGroundHeight(x, z) {
            if (this.currentMapId === 'warzone_industrial_2000' || this.currentMapId === 'procedural_industrial_battlefield') {
                if (x >= this.westHeightmap.minX && x <= this.westHeightmap.maxX) {
                    return this.westHeightmap.sampleHeight(x, z);
                }
                return 0.0;
            }
            if (this.currentMapId === 'pier_24_rain_terminal') {
                if (x >= 10.0 && x <= 110.0 && z >= 0.0 && z <= 30.0) {
                    return 1.2;
                }
                return 0.0;
            }
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                const h = this.terrain.getHeightAt(x, z);
                if (typeof h === 'number' && !Number.isNaN(h)) return h;
            }
            return 0.0;
        }

        getHeightAt(x, z) {
            return this._getGroundHeight(x, z);
        }

        getWalkableSurfaceHeightAt(x, z, currentY) {
            let bestY = this._getGroundHeight(x, z);
            if (this.currentMapId === 'warzone_industrial_2000' || this.currentMapId === 'procedural_industrial_battlefield') {
                const tInfo = this.westHeightmap.evaluateTunnel(x, z);
                if (tInfo) {
                    if (tInfo.kind === 'portal') return tInfo.floorY;
                    if (tInfo.kind === 'shaft' && typeof currentY === 'number' && currentY < -0.8) {
                        return tInfo.floorY;
                    }
                }
            }

            const near = this.spatialGrid.queryAABB(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
            const refY = typeof currentY === 'number' ? currentY : bestY;
            for (let i = 0; i < near.length; i++) {
                const item = near[i];
                if (!item.blocksMovement) continue;
                const b = item.aabb;
                if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
                let topY = b.maxY;
                if (item.ramp) {
                    const r = item.ramp;
                    const denom = (r.end - r.start);
                    const t = Math.abs(denom) > 1e-5
                        ? clamp(r.axis === 'x' ? (x - r.start) / denom : (z - r.start) / denom, 0, 1)
                        : 0;
                    topY = lerp(r.startY, r.endY, t);
                }
                if (topY <= refY + 0.42 && topY > bestY) {
                    bestY = topY;
                }
            }
            return bestY;
        }

        getWalkableHeightAt(x, currentY, z) {
            return this.getWalkableSurfaceHeightAt(x, z, currentY);
        }

        getFloorHeightAt(x, currentY, z) {
            return this.getWalkableSurfaceHeightAt(x, z, currentY);
        }

        getBlockInfoAt(x, z) {
            if (this._activeGridMeta) {
                const m = this._activeGridMeta;
                const gx = clamp(Math.floor(x / m.cellSize), 0, m.gridX - 1);
                const gz = clamp(Math.floor(z / m.cellSize), 0, m.gridZ - 1);
                return this._blockRegistry[gz * m.gridX + gx] || null;
            }
            const gx = clamp(Math.floor((x + BATTLEFIELD_BOUNDS.halfSize) / 100.0), 0, 19);
            const gz = clamp(Math.floor((z + BATTLEFIELD_BOUNDS.halfSize) / 100.0), 0, 19);
            return this._blockRegistry[gz * 20 + gx] || null;
        }

        getDistrictAt(x, z) {
            if (this.terrain && typeof this.terrain.getDistrictAt === 'function' && resolveTacticalMapSpec(this.currentMapId)) {
                return this.terrain.getDistrictAt(x, z);
            }
            if (resolveTacticalMapSpec(this.currentMapId) || this.currentMapId === 'warzone_ruined_street_legacy') {
                return this.currentMapId;
            }
            const info = this.getBlockInfoAt(x, z);
            return info ? info.district : DISTRICT_TYPES.FINANCIAL_CBD;
        }

        getPlayerSpawnPoint() {
            const spec = resolveTacticalMapSpec(this.currentMapId);
            if (spec) {
                return { x: spec.playerSpawn.x, y: spec.playerSpawn.y, z: spec.playerSpawn.z, yaw: spec.playerSpawn.yaw };
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return { x: 0.0, y: 0.0, z: 16.0 };
            }
            return { x: 0.0, y: 0.0, z: 108.0 };
        }
        getSpawnPoints() {
            return this.spawnPoints.slice();
        }

        getEnemySpawnCandidates() {
            return this.spawnPoints.slice();
        }

        getRandomSpawnPoints(count, playerPos) {
            const pool = this.spawnPoints.slice();
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = pool[i];
                pool[i] = pool[j];
                pool[j] = tmp;
            }
            if (!playerPos || typeof playerPos.x !== 'number') {
                return pool.slice(0, count || pool.length);
            }
            const filtered = pool.filter((pt) => Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z) >= 34.0);
            return filtered.slice(0, count || filtered.length);
        }

        queryCollidersNear(x, z, radius) {
            const r = typeof radius === 'number' && radius > 0 ? radius : 14.0;
            return this.spatialGrid.queryAABB(x - r, z - r, x + r, z + r);
        }

        getColliders() {
            return this.buildings;
        }

        getObstacles() {
            return this.buildings;
        }

        getBuildings() {
            return this.buildings;
        }

        raycast(origin, direction, maxDistance) {
            if (!origin || !direction) return null;
            const hit = this.spatialGrid.raycast(origin, direction, maxDistance);
            if (!hit) return null;
            return {
                hit: true,
                distance: hit.distance,
                point: hit.point,
                surfaceType: (hit.collider && hit.collider.surfaceType) || 'concrete',
                collider: hit.collider
            };
        }

        _registerElement(cfg) {
            const baseY = cfg.baseY !== undefined ? cfg.baseY : (this._getGroundHeight(cfg.x, cfg.z) + (cfg.yOffset || 0));
            const aabb = computeRotatedAABB(cfg.x, baseY, cfg.z, cfg.width, cfg.height, cfg.depth, cfg.rotY, cfg.rotX);

            const entry = {
                id: cfg.id,
                kind: cfg.kind || 'structure',
                x: cfg.x,
                y: baseY,
                z: cfg.z,
                width: cfg.width,
                height: cfg.height,
                depth: cfg.depth,
                aabb: aabb,
                surfaceType: cfg.surfaceType || 'concrete',
                blocksMovement: cfg.blocksMovement !== false,
                blocksBullets: cfg.blocksBullets !== false,
                ramp: cfg.ramp || null
            };

            this.buildings.push(entry);
            this.spatialGrid.insert(entry);

            if (!cfg.skipVisual && this._activeBatch && cfg.material) {
                this._activeBatch.addBox(
                    cfg.matKey || 'concrete',
                    cfg.material,
                    cfg.x,
                    baseY + cfg.height * 0.5,
                    cfg.z,
                    cfg.width,
                    cfg.height,
                    cfg.depth,
                    cfg.rotY || 0,
                    cfg.rotX || 0,
                    cfg.colorHex
                );
            }
            return entry;
        }

        _addStructuralBox(cfg) {
            const THREE = global.THREE;
            const groundY = cfg.useAbsoluteY ? 0 : this._getGroundHeight(cfg.x, cfg.z);
            const baseY = cfg.baseY !== undefined ? cfg.baseY : (groundY + (cfg.yOffset || 0));
            const geo = new THREE.BoxGeometry(cfg.width, cfg.height, cfg.depth);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, cfg.material);
            mesh.name = cfg.id;
            mesh.position.set(cfg.x, baseY + cfg.height * 0.5, cfg.z);
            if (cfg.rotY) mesh.rotation.y = cfg.rotY;
            if (cfg.rotX) mesh.rotation.x = cfg.rotX;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.rootGroup.add(mesh);

            const aabb = computeRotatedAABB(cfg.x, baseY, cfg.z, cfg.width, cfg.height, cfg.depth, cfg.rotY, cfg.rotX);
            const entry = {
                id: cfg.id,
                kind: cfg.kind || 'box',
                x: cfg.x, y: baseY, z: cfg.z,
                width: cfg.width, height: cfg.height, depth: cfg.depth,
                aabb: aabb,
                surfaceType: cfg.surfaceType || 'concrete',
                blocksMovement: cfg.blocksMovement !== false,
                blocksBullets: cfg.blocksBullets !== false,
                ramp: cfg.ramp || null
            };
            this.buildings.push(entry);
            this.spatialGrid.insert(entry);
            return entry;
        }

        _createUrbanMaterials() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const roadTex = createAsphaltRoadPBRTextures(THREE, this._disposables, 1, 8);
            const corrTex = createCorrugatedMetalPBRTextures(THREE, this._disposables);
            const glassBlueTex = createCurtainWallFacadeTexture(THREE, this._disposables, 'deep_blue_glass');
            const louverTex = createCurtainWallFacadeTexture(THREE, this._disposables, 'louver_silver');
            const exoTex = createCurtainWallFacadeTexture(THREE, this._disposables, 'steel_exoskeleton');
            const helipadTex = createHelipadTexture(THREE, this._disposables);

            const makeStd = (opts) => {
                const m = new THREE.MeshStandardMaterial(opts);
                this._disposables.push(m);
                return m;
            };

            return {
                concrete: makeStd({ color: 0x9aa0a8, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.03, roughness: 0.85, metalness: 0.06 }),
                concreteDark: makeStd({ color: 0x5c636c, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.88, metalness: 0.08 }),
                asphalt: makeStd({ color: 0xffffff, map: roadTex.map, roughness: 0.88, metalness: 0.05 }),
                asphaltPlain: makeStd({ color: 0x262a30, roughness: 0.9, metalness: 0.04 }),
                sidewalk: makeStd({ color: 0x7e858e, map: concTex.map, roughness: 0.82, metalness: 0.05 }),
                darkSteel: makeStd({ color: 0x232931, roughness: 0.42, metalness: 0.78 }),
                gantryBlue: makeStd({ color: 0x1a568c, roughness: 0.45, metalness: 0.65 }),
                containerMetal: makeStd({ color: 0xffffff, map: corrTex.map, bumpMap: corrTex.bumpMap, bumpScale: 0.05, roughness: 0.56, metalness: 0.42 }),
                warehouseSteel: makeStd({ color: 0x586675, map: corrTex.map, bumpMap: corrTex.bumpMap, bumpScale: 0.04, roughness: 0.52, metalness: 0.55 }),
                curtainBlue: makeStd({ color: 0xffffff, map: glassBlueTex, roughness: 0.18, metalness: 0.72 }),
                curtainLouver: makeStd({ color: 0xffffff, map: louverTex, roughness: 0.35, metalness: 0.65 }),
                curtainExo: makeStd({ color: 0xffffff, map: exoTex, roughness: 0.25, metalness: 0.75 }),
                tintedGlass: makeStd({ color: 0x4b7ea6, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.52 }),
                stuccoWarm: makeStd({ color: 0xb6aca0, map: concTex.map, roughness: 0.84, metalness: 0.04 }),
                techWhite: makeStd({ color: 0xd5dbe2, map: concTex.map, roughness: 0.68, metalness: 0.12 }),
                signCanopy: makeStd({ color: 0x2b4560, roughness: 0.55, metalness: 0.35 }),
                sandbag: makeStd({ color: 0x8c7b5c, roughness: 0.94, metalness: 0.02 }),
                tentOlive: makeStd({ color: 0x3b4d3b, roughness: 0.88, metalness: 0.04 }),
                helipad: makeStd({ color: 0x2d333b, roughness: 0.8, metalness: 0.1 }),
                helipadPad: makeStd({ color: 0xffffff, map: helipadTex, roughness: 0.78, metalness: 0.08 }),
                beaconRed: makeStd({ color: 0xff2a2a, emissive: 0xff1e1e, emissiveIntensity: 1.6, roughness: 0.3 })
            };
        }

        // ====================================================================
        // 9. 保留既有地圖：室內靶場（firing_range）與經典殘破街道（legacy）
        // ====================================================================

        _buildIndoorRangeStructure() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 6, 3);
            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const indTex = createIndustrialWallTexture(THREE, this._disposables);

            const wallMat = new THREE.MeshStandardMaterial({
                color: 0x6c737c,
                map: indTex,
                bumpMap: concTex.bumpMap,
                bumpScale: 0.03,
                roughness: 0.82,
                metalness: 0.12
            });
            const acousticMat = new THREE.MeshStandardMaterial({
                color: 0x2b313a,
                map: foamTex,
                roughness: 0.92,
                metalness: 0.04
            });
            const steelMat = new THREE.MeshStandardMaterial({
                color: 0x242a32,
                roughness: 0.42,
                metalness: 0.76
            });
            const benchMat = new THREE.MeshStandardMaterial({
                color: 0x3e4650,
                roughness: 0.62,
                metalness: 0.38
            });
            const backstopMat = new THREE.MeshStandardMaterial({
                color: 0x1c2026,
                roughness: 0.75,
                metalness: 0.45
            });
            this._disposables.push(wallMat, acousticMat, steelMat, benchMat, backstopMat);

            const hw = RANGE_DIMENSIONS.halfWidth;
            const wh = RANGE_DIMENSIONS.wallHeight;
            const fz = RANGE_DIMENSIONS.frontZ;
            const bz = RANGE_DIMENSIONS.backZ;
            const lenZ = fz - bz;
            const midZ = (fz + bz) * 0.5;

            // 左右側混凝土外牆與吸音泡棉內襯
            this._addStructuralBox({
                id: 'range_wall_west', kind: 'range_wall',
                x: -hw - 0.5, baseY: 0, z: midZ,
                width: 1.0, height: wh, depth: lenZ + 2.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_wall_east', kind: 'range_wall',
                x: hw + 0.5, baseY: 0, z: midZ,
                width: 1.0, height: wh, depth: lenZ + 2.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_foam_west', kind: 'range_acoustic',
                x: -hw + 0.08, baseY: 1.0, z: midZ,
                width: 0.16, height: wh - 1.4, depth: lenZ - 1.0,
                material: acousticMat, surfaceType: 'wood', blocksMovement: false, blocksBullets: false, useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_foam_east', kind: 'range_acoustic',
                x: hw - 0.08, baseY: 1.0, z: midZ,
                width: 0.16, height: wh - 1.4, depth: lenZ - 1.0,
                material: acousticMat, surfaceType: 'wood', blocksMovement: false, blocksBullets: false, useAbsoluteY: true
            });

            // 前後端牆與防彈鋼板斜坡擋彈牆（Backstop）
            this._addStructuralBox({
                id: 'range_wall_south', kind: 'range_wall',
                x: 0, baseY: 0, z: fz + 0.5,
                width: hw * 2 + 2.0, height: wh, depth: 1.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_wall_north', kind: 'range_wall',
                x: 0, baseY: 0, z: bz - 0.5,
                width: hw * 2 + 2.0, height: wh, depth: 1.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_bullet_backstop', kind: 'range_backstop',
                x: 0, baseY: 0, z: bz + 1.2,
                width: hw * 2 - 0.4, height: wh - 0.4, depth: 1.4,
                rotX: 0.24,
                material: backstopMat, surfaceType: 'steel', useAbsoluteY: true
            });

            // 屋頂與防跳彈鋼結構頂棚擋板（Baffles）
            this._addStructuralBox({
                id: 'range_ceiling_slab', kind: 'range_ceiling',
                x: 0, baseY: wh, z: midZ,
                width: hw * 2 + 2.0, height: 0.5, depth: lenZ + 2.0,
                material: wallMat, surfaceType: 'concrete', blocksMovement: false, useAbsoluteY: true
            });

            for (let z = 2.0; z >= bz + 6.0; z -= 6.0) {
                this._addStructuralBox({
                    id: 'range_baffle_' + Math.abs(Math.round(z)), kind: 'range_baffle',
                    x: 0, baseY: wh - 1.15, z: z,
                    width: hw * 2 - 0.4, height: 1.15, depth: 0.28,
                    material: steelMat, surfaceType: 'steel', blocksMovement: false, useAbsoluteY: true
                });
            }

            // 4 條標準射擊道隔板與射擊台（Z = 5.2）
            const stallDividersX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < stallDividersX.length; i++) {
                this._addStructuralBox({
                    id: 'range_stall_div_' + i, kind: 'range_stall',
                    x: stallDividersX[i], baseY: 0, z: 5.2,
                    width: 0.16, height: 2.35, depth: 2.2,
                    material: steelMat, surfaceType: 'steel', useAbsoluteY: true
                });
            }

            for (let i = 0; i < SHOOTING_LANES_X.length; i++) {
                this._addStructuralBox({
                    id: 'range_bench_' + i, kind: 'range_bench',
                    x: SHOOTING_LANES_X[i], baseY: 0, z: 4.55,
                    width: 4.1, height: 0.96, depth: 0.85,
                    material: benchMat, surfaceType: 'steel', useAbsoluteY: true
                });
            }

            this.spawnPoints = [];
        }

        _buildWarzoneRuinedStreet() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);

            for (let i = 0; i < WARZONE_STREET_BUILDINGS.length; i++) {
                const b = WARZONE_STREET_BUILDINGS[i];
                const mat = new THREE.MeshStandardMaterial({
                    color: b.color,
                    map: concTex.map,
                    bumpMap: concTex.bumpMap,
                    bumpScale: 0.04,
                    roughness: 0.88,
                    metalness: 0.08
                });
                this._disposables.push(mat);

                this._addStructuralBox({
                    id: b.id,
                    kind: b.kind,
                    x: b.x,
                    z: b.z,
                    width: b.width,
                    height: b.height,
                    depth: b.depth,
                    rotY: b.rotationY || 0,
                    material: mat,
                    surfaceType: b.surfaceType || 'concrete'
                });
            }

            this.spawnPoints = [
                { x: -7.5, y: 0.0, z: -24.0, sector: 'legacy_street_nw' },
                { x: 7.5, y: 0.0, z: -24.0, sector: 'legacy_street_ne' },
                { x: -8.0, y: 0.0, z: -6.0, sector: 'legacy_street_w' },
                { x: 8.0, y: 0.0, z: -6.0, sector: 'legacy_street_e' },
                { x: 0.0, y: 0.0, z: -28.0, sector: 'legacy_street_n' }
            ];
        }

        // ====================================================================
        // 10. 2000 × 2000 都市戰場主建構流程（400 區塊全覆蓋）
        // ====================================================================

        _buildProceduralUrbanBattlefield() {
            const THREE = global.THREE;
            const materials = this._createUrbanMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this._blockRegistry = new Array(400);
            this.spawnPoints = [];

            const builder = new ArchitecturalBuildingBuilder(this, materials, batch);

            // 1. 全圖 20 × 20 道路網與人行道基底（12m 雙向馬路 + 4m 人行道）
            this._buildUrbanRoadAndSidewalkGrid(materials, batch);

            // 2. 地圖邊界防線（X = ±1000, Z = ±1000，高 14.4m 防爆隔離牆與鋼構瞭望哨塔）
            this._buildCityPerimeterDefense(materials, batch);

            // 3. [0] 全圖唯一核心地標：【蒼穹通訊塔與環形金融中心】（中央 2 × 2 區塊）
            this._buildCoreSkylineLandmark(materials, batch, builder);

            // 4. [5] 都市高架橋與立體交通樞紐網（X = ±500, Z = ±500，高 10.8m，每 32m T 型橋墩，每 300m 匝道與天橋）
            this._buildUrbanViaductNetwork(materials, batch);

            // 5. 逐區塊（400 個 100 × 100 街區）按分區規範與四大工程約束生成建築
            for (let gz = 0; gz < 20; gz++) {
                for (let gx = 0; gx < 20; gx++) {
                    const district = resolveBlockDistrict(gx, gz);
                    const minX = -1000.0 + gx * 100.0;
                    const minZ = -1000.0 + gz * 100.0;
                    const info = {
                        gx: gx,
                        gz: gz,
                        minX: minX,
                        maxX: minX + 100.0,
                        minZ: minZ,
                        maxZ: minZ + 100.0,
                        centerX: minX + 50.0,
                        centerZ: minZ + 50.0,
                        district: district
                    };
                    this._blockRegistry[gz * 20 + gx] = info;

                    if (district === DISTRICT_TYPES.CORE_LANDMARK) {
                        continue; // 已由 _buildCoreSkylineLandmark 建構
                    } else if (district === DISTRICT_TYPES.CIVIC_PLAZA) {
                        this._buildCivicCenterPlazaBlock(info, materials, batch);
                    } else if (district === DISTRICT_TYPES.FINANCIAL_CBD) {
                        this._buildFinancialCbdBlock(info, materials, batch, builder);
                    } else if (district === DISTRICT_TYPES.TECH_TERRACED) {
                        this._buildTechTerracedBlock(info, materials, batch, builder);
                    } else if (district === DISTRICT_TYPES.CONTAINER_PORT) {
                        this._buildContainerPortBlock(info, materials, batch);
                    } else if (district === DISTRICT_TYPES.VIADUCT_CORRIDOR) {
                        this._buildViaductUnderBlock(info, materials, batch, builder);
                    } else {
                        this._buildMixedCommercialBlock(info, materials, batch, builder);
                    }
                }
            }

            // 6. 註冊西側地下混凝土隧道錨點為戰術出生點
            for (let i = 0; i < WEST_TUNNEL_SPEC.transverseZ.length; i++) {
                const tz = WEST_TUNNEL_SPEC.transverseZ[i];
                this.spawnPoints.push({
                    x: WEST_TUNNEL_SPEC.spineX,
                    y: WEST_TUNNEL_SPEC.floorY,
                    z: tz,
                    sector: 'west_underground_tunnel',
                    district: DISTRICT_TYPES.CONTAINER_PORT
                });
            }

            // 將所有合批建築幾何一次性送入 InstancedMesh
            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        _buildUrbanRoadAndSidewalkGrid(materials, batch) {
            // 沿 21 條網格軸線（-1000 ~ +1000，間距 100）鋪設 12m 雙向柏油馬路與兩側 4m 人行道
            // 西側丘陵（X < -700）依據地形起伏自動貼合高度
            for (let i = 0; i <= 20; i++) {
                const coord = -1000.0 + i * 100.0;
                const isWestHillLine = coord < -700.0;

                // 南北向主幹道（沿 Z 軸）
                if (!isWestHillLine) {
                    batch.addBox('asphalt', materials.asphalt, coord, 0.022, 0.0, 12.0, 0.044, 2000.0, 0, 0);
                    batch.addBox('sidewalk', materials.sidewalk, coord - 8.0, 0.082, 0.0, 4.0, 0.164, 2000.0, 0, 0);
                    batch.addBox('sidewalk', materials.sidewalk, coord + 8.0, 0.082, 0.0, 4.0, 0.164, 2000.0, 0, 0);
                }

                // 東西向主幹道（東側平地段 X ∈ [-700, +1000]）
                batch.addBox('asphalt', materials.asphalt, 150.0, 0.018, coord, 1700.0, 0.036, 12.0, Math.PI * 0.5, 0);
                batch.addBox('sidewalk', materials.sidewalk, 150.0, 0.078, coord - 8.0, 1700.0, 0.156, 4.0, 0, 0);
                batch.addBox('sidewalk', materials.sidewalk, 150.0, 0.078, coord + 8.0, 1700.0, 0.156, 4.0, 0, 0);
            }
        }

        // ====================================================================
        // 分區 [6] 城市隔離外牆與瞭望哨塔（X = ±1000, Z = ±1000，高 14.4m）
        // ====================================================================

        _buildCityPerimeterDefense(materials, batch) {
            const wallH = ARCHITECT_CONSTRAINTS.perimeterWallHeight; // 14.4（4 層模數高）
            const wallT = 1.6;
            const half = BATTLEFIELD_BOUNDS.halfSize; // 1000.0

            const sides = [
                { id: 'perim_n', axis: 'x', fixed: -half + 0.8 },
                { id: 'perim_s', axis: 'x', fixed: +half - 0.8 },
                { id: 'perim_w', axis: 'z', fixed: -half + 0.8 },
                { id: 'perim_e', axis: 'z', fixed: +half - 0.8 }
            ];

            for (let s = 0; s < sides.length; s++) {
                const side = sides[s];
                // 每 20 單位為一段預製混凝土防爆牆 + 扶壁肋柱
                for (let pos = -half + 10.0; pos <= half - 10.0; pos += 20.0) {
                    const wx = side.axis === 'x' ? pos : side.fixed;
                    const wz = side.axis === 'x' ? side.fixed : pos;
                    const w = side.axis === 'x' ? 20.0 : wallT;
                    const d = side.axis === 'x' ? wallT : 20.0;

                    this._registerElement({
                        id: side.id + '_seg_' + Math.round(pos + 1000),
                        kind: 'perimeter_blast_wall',
                        x: wx, z: wz,
                        width: w, height: wallH, depth: d,
                        baseY: 0.0,
                        matKey: 'concrete_dark', material: materials.concreteDark,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 牆體扶壁加強柱
                    batch.addBox(
                        'concrete', materials.concrete,
                        wx, wallH * 0.5, wz,
                        side.axis === 'x' ? 1.2 : wallT + 0.8,
                        wallH,
                        side.axis === 'x' ? wallT + 0.8 : 1.2
                    );

                    // 每 200 單位配置一座鋼結構瞭望哨塔（平台高 10.8m + 頂棚 14.4m）
                    if (Math.abs(pos % 200.0) < 15.0) {
                        const inward = side.fixed < 0 ? 4.2 : -4.2;
                        const tx = side.axis === 'x' ? wx : (side.fixed + inward);
                        const tz = side.axis === 'x' ? (side.fixed + inward) : wz;

                        // 四根角鋼立柱
                        const legs = [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]];
                        for (let l = 0; l < 4; l++) {
                            batch.addBox(
                                'dark_steel', materials.darkSteel,
                                tx + legs[l][0], 7.2, tz + legs[l][1],
                                0.35, 14.4, 0.35
                            );
                        }
                        // 哨塔觀察平台（y = 10.8m）
                        this._registerElement({
                            id: side.id + '_tower_deck_' + Math.round(pos + 1000),
                            kind: 'watchtower_deck',
                            x: tx, z: tz,
                            width: 4.4, height: 0.3, depth: 4.4,
                            baseY: 10.8,
                            matKey: 'dark_steel', material: materials.darkSteel,
                            surfaceType: 'steel',
                            blocksMovement: true, blocksBullets: true
                        });
                        // 哨塔頂棚（y = 14.4m）
                        batch.addBox(
                            'warehouse_steel', materials.warehouseSteel,
                            tx, 14.4, tz,
                            4.8, 0.25, 4.8
                        );
                    }
                }
            }
        }

        // ====================================================================
        // 分區 [0] 全圖唯一核心地標：【蒼穹通訊塔與環形金融中心】（中央 2 × 2 區塊）
        // ====================================================================

        _buildCoreSkylineLandmark(materials, batch, builder) {
            const L = LANDMARK_SPECS; // outerRadius = 72 (外徑 144), innerRadius = 32 (內徑 64), mallHeight = 10.8, towerHeight = 180
            const outerR = L.atriumOuterRadius; // 72.0
            const innerR = L.atriumInnerRadius; // 32.0
            const sunkenY = L.atriumSunkenY;    // -1.8

            // 1. 正八邊形下沉式玻璃中庭商場（3 層，層高 3.6，總高 10.8m）
            // 沿 8 個方位角建構內環開放式走廊（半徑 36~44）與外環商場樓板（半徑 44~68）
            for (let f = 0; f < L.mallFloors; f++) {
                const floorY = f * 3.6;
                for (let seg = 0; seg < 8; seg++) {
                    const ang = (seg * Math.PI) / 4.0;
                    const midR = (outerR + innerR) * 0.5; // 52.0
                    const radialSpan = outerR - innerR - 4.0; // 36.0
                    const chordLen = 2.0 * midR * Math.tan(Math.PI / 8.0) - 2.0; // ~41.0
                    const cx = Math.cos(ang) * midR;
                    const cz = Math.sin(ang) * midR;

                    // 環形商場樓板（二、三層開放式走廊可多角度對槍）
                    this._registerElement({
                        id: 'landmark_mall_slab_f' + f + '_s' + seg,
                        kind: 'landmark_mall_floor',
                        x: cx, z: cz,
                        width: radialSpan, height: 0.36, depth: chordLen,
                        baseY: floorY - 0.36,
                        rotY: -ang,
                        matKey: 'concrete', material: materials.concrete,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 內環 1.1m 鋼化玻璃安全護欄（俯瞰中央下沉中庭與雙子塔）
                    if (f > 0) {
                        const railR = innerR + 2.2;
                        const railChord = 2.0 * railR * Math.tan(Math.PI / 8.0);
                        this._registerElement({
                            id: 'landmark_mall_rail_f' + f + '_s' + seg,
                            kind: 'landmark_glass_rail',
                            x: Math.cos(ang) * railR, z: Math.sin(ang) * railR,
                            width: 0.16, height: 1.1, depth: railChord,
                            baseY: floorY,
                            rotY: -ang,
                            matKey: 'tinted_glass', material: materials.tintedGlass,
                            surfaceType: 'glass',
                            blocksMovement: true, blocksBullets: false
                        });
                    }
                }
            }

            // 環形商場頂層 10.8m 屋頂與 1.2m 女兒牆
            for (let seg = 0; seg < 8; seg++) {
                const ang = (seg * Math.PI) / 4.0;
                const midR = (outerR + innerR) * 0.5;
                const radialSpan = outerR - innerR - 4.0;
                const chordLen = 2.0 * midR * Math.tan(Math.PI / 8.0) - 2.0;
                this._registerElement({
                    id: 'landmark_mall_roof_s' + seg,
                    kind: 'landmark_mall_roof',
                    x: Math.cos(ang) * midR, z: Math.sin(ang) * midR,
                    width: radialSpan, height: 0.4, depth: chordLen,
                    baseY: L.mallHeight - 0.4,
                    rotY: -ang,
                    matKey: 'concrete', material: materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });
            }

            // 2. 外圍 16 根斜向巨型鋼骨桁架均勻支撐環形中庭（22.5° 均布）
            for (let t = 0; t < L.diagonalTrussCount; t++) {
                const ang = (t * Math.PI * 2.0) / L.diagonalTrussCount;
                const trussR = outerR + 3.5;
                const tx = Math.cos(ang) * trussR;
                const tz = Math.sin(ang) * trussR;

                batch.addBox('dark_steel', materials.darkSteel, tx, 6.2, tz, 1.1, 13.4, 1.1, -ang, 0.24);
                batch.addBox('gantry_blue', materials.gantryBlue, Math.cos(ang) * (outerR + 0.8), 5.6, Math.sin(ang) * (outerR + 0.8), 0.75, 11.6, 0.75, -ang, -0.18);

                this._registerElement({
                    id: 'landmark_truss_base_col_' + t,
                    kind: 'landmark_truss_pier',
                    x: Math.cos(ang) * (outerR + 2.2),
                    z: Math.sin(ang) * (outerR + 2.2),
                    width: 1.6,
                    height: 4.0,
                    depth: 1.6,
                    baseY: 0.0,
                    matKey: 'dark_steel',
                    surfaceType: 'steel',
                    blocksMovement: true,
                    blocksBullets: true,
                    skipVisual: true
                });
            }

            // 3. 中央雙子結構通訊塔（總高 180 單位 = 50 層模數高，四根主承重鋼柱 + X 型抗風斜撐）
            const twinCenters = [
                { id: 'twin_west', x: -16.0, z: 0.0 },
                { id: 'twin_east', x: +16.0, z: 0.0 }
            ];

            for (let tw = 0; tw < twinCenters.length; tw++) {
                const tc = twinCenters[tw];
                const halfSpan = 6.0; // 每座塔 12 × 12 模數跨距

                // 四根巨型主承重鋼柱從 y = -1.8 貫通至 y = 180.0
                const colSign = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
                for (let c = 0; c < 4; c++) {
                    const cx = tc.x + colSign[c][0] * halfSpan;
                    const cz = tc.z + colSign[c][1] * halfSpan;
                    this._registerElement({
                        id: tc.id + '_main_col_' + c,
                        kind: 'landmark_tower_column',
                        x: cx, z: cz,
                        width: 1.4, height: L.towerHeight - sunkenY, depth: 1.4,
                        baseY: sunkenY,
                        matKey: 'dark_steel', material: materials.darkSteel,
                        surfaceType: 'steel',
                        blocksMovement: true, blocksBullets: true
                    });
                }

                // 雙子塔玻璃帷幕核心與每 18.0 單位（5 層）X 型抗風斜撐
                for (let tierY = 0; tierY < L.towerHeight; tierY += 18.0) {
                    const segH = Math.min(18.0, L.towerHeight - tierY);
                    // 塔身玻璃幕牆核心
                    this._registerElement({
                        id: tc.id + '_shaft_' + Math.round(tierY),
                        kind: 'landmark_tower_shaft',
                        x: tc.x, z: tc.z,
                        width: 10.4, height: segH, depth: 10.4,
                        baseY: tierY,
                        matKey: 'curtain_blue', material: materials.curtainBlue,
                        surfaceType: 'glass',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 四面外露 X 型抗風斜撐鋼樑
                    const braceLen = Math.hypot(12.0, segH);
                    const braceAng = Math.atan2(12.0, segH);
                    const midY = tierY + segH * 0.5;
                    // 南北兩面 X 斜撐
                    batch.addBox('dark_steel', materials.darkSteel, tc.x, midY, tc.z - halfSpan, 0.45, braceLen, 0.45, 0, braceAng);
                    batch.addBox('dark_steel', materials.darkSteel, tc.x, midY, tc.z - halfSpan, 0.45, braceLen, 0.45, 0, -braceAng);
                    batch.addBox('dark_steel', materials.darkSteel, tc.x, midY, tc.z + halfSpan, 0.45, braceLen, 0.45, 0, braceAng);
                    batch.addBox('dark_steel', materials.darkSteel, tc.x, midY, tc.z + halfSpan, 0.45, braceLen, 0.45, 0, -braceAng);
                }

                // 塔頂通訊針塔（180m ~ 208m）
                batch.addCylinder('dark_steel', materials.darkSteel, tc.x, L.towerHeight + 14.0, tc.z, 0.15, 1.1, 28.0, 12);
                batch.addBox('beacon_red', materials.beaconRed, tc.x, L.towerHeight + 28.4, tc.z, 0.6, 0.6, 0.6);
            }

            // 4. 三座桁架式玻璃空中連廊（精準對接 54.0m / 108.0m / 151.2m 樓板開口）
            for (let b = 0; b < L.skybridgeHeights.length; b++) {
                const sbY = L.skybridgeHeights[b];
                const bridgeSpanX = 20.0; // 橫跨 twin_west (-16) 與 twin_east (+16) 內緣 (-6 ~ +6 + 嵌入段)
                const bridgeW = 6.4;
                const bridgeH = 3.6;

                // 連廊可通行鋼混樓板
                this._registerElement({
                    id: 'landmark_skybridge_deck_' + b,
                    kind: 'landmark_skybridge',
                    x: 0.0, z: 0.0,
                    width: bridgeSpanX, height: 0.38, depth: bridgeW,
                    baseY: sbY - 0.38,
                    matKey: 'concrete', material: materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });

                // 連廊頂蓋
                this._registerElement({
                    id: 'landmark_skybridge_roof_' + b,
                    kind: 'landmark_skybridge_roof',
                    x: 0.0, z: 0.0,
                    width: bridgeSpanX, height: 0.32, depth: bridgeW,
                    baseY: sbY + bridgeH,
                    matKey: 'dark_steel', material: materials.darkSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true
                });

                // 兩側鋼化玻璃幕牆護欄與桁架斜腹桿
                this._registerElement({
                    id: 'landmark_skybridge_glass_n_' + b,
                    kind: 'landmark_skybridge_glass',
                    x: 0.0, z: -bridgeW * 0.5 + 0.1,
                    width: bridgeSpanX, height: bridgeH, depth: 0.16,
                    baseY: sbY,
                    matKey: 'tinted_glass', material: materials.tintedGlass,
                    surfaceType: 'glass',
                    blocksMovement: true, blocksBullets: false
                });
                this._registerElement({
                    id: 'landmark_skybridge_glass_s_' + b,
                    kind: 'landmark_skybridge_glass',
                    x: 0.0, z: +bridgeW * 0.5 - 0.1,
                    width: bridgeSpanX, height: bridgeH, depth: 0.16,
                    baseY: sbY,
                    matKey: 'tinted_glass', material: materials.tintedGlass,
                    surfaceType: 'glass',
                    blocksMovement: true, blocksBullets: false
                });

                // 空中連廊與環形中庭戰術出生點
                this.spawnPoints.push({
                    x: 0.0, y: sbY, z: 0.0,
                    sector: 'skyline_skybridge_' + Math.round(sbY),
                    district: DISTRICT_TYPES.CORE_LANDMARK
                });
            }

            // 5. 高速工業貨梯／鋼構坡道連通井（連接底層中庭與環形商場二、三層及高空連廊）
            const rampAngles = [Math.PI * 0.5, -Math.PI * 0.5];
            for (let r = 0; r < rampAngles.length; r++) {
                const ang = rampAngles[r];
                const rx = Math.cos(ang) * 48.0;
                const rz = Math.sin(ang) * 48.0;
                this._registerElement({
                    id: 'landmark_atrium_ramp_' + r,
                    kind: 'landmark_access_ramp',
                    x: rx, z: rz,
                    width: 4.0, height: 0.3, depth: 16.0,
                    baseY: 1.8,
                    rotX: 0.22,
                    matKey: 'dark_steel', material: materials.darkSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true,
                    ramp: {
                        axis: 'z',
                        start: rz - 8.0,
                        end: rz + 8.0,
                        startY: 0.0,
                        endY: 3.6
                    }
                });
            }

            this.spawnPoints.push(
                { x: -48.0, y: 0.0, z: 0.0, sector: 'atrium_mall_west', district: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 48.0, y: 0.0, z: 0.0, sector: 'atrium_mall_east', district: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0, y: 3.6, z: -48.0, sector: 'atrium_mall_2f_north', district: DISTRICT_TYPES.CORE_LANDMARK }
            );
        }

        // ====================================================================
        // 分區 [1] 摩天商業金融區（約 60 區塊，22 ~ 38 層超高層玻璃帷幕大樓）
        // ====================================================================

        _buildFinancialCbdBlock(info, materials, batch, builder) {
            const C = ARCHITECT_CONSTRAINTS;
            const N = C.structuralCells; // 17
            const h1 = hash2D(info.gx, info.gz, 101);
            const h2 = hash2D(info.gx, info.gz, 202);
            const h3 = hash2D(info.gx, info.gz, 303);

            // 層數 22 ~ 38 層（高度 79.2 ~ 136.8 單位）
            const totalFloors = 22 + Math.floor(h1 * 17);
            const fh = C.floorHeight; // 3.6

            // 三種工業級幕牆模組
            const curtainStyles = [
                { key: 'curtain_blue', mat: materials.curtainBlue },
                { key: 'curtain_louver', mat: materials.curtainLouver },
                { key: 'curtain_exo', mat: materials.curtainExo }
            ];
            const stylePick = curtainStyles[Math.floor(h2 * curtainStyles.length) % curtainStyles.length];

            // 四種標準建築平面：0=L型, 1=工字型, 2=十字型, 3=切角矩形
            const shapeType = Math.floor(h3 * 4);
            const baseMask = Array.from({ length: N }, () => new Array(N).fill(false));
            const upperMask = Array.from({ length: N }, () => new Array(N).fill(false));

            for (let ix = 1; ix < N - 1; ix++) {
                for (let iz = 1; iz < N - 1; iz++) {
                    let active = false;
                    if (shapeType === 0) {
                        // L型平面
                        active = (ix <= 9 || iz <= 9);
                    } else if (shapeType === 1) {
                        // 工字型平面
                        active = (iz <= 4 || iz >= 12 || (ix >= 6 && ix <= 10));
                    } else if (shapeType === 2) {
                        // 十字型平面
                        active = ((ix >= 5 && ix <= 11) || (iz >= 5 && iz <= 11));
                    } else {
                        // 切角矩形平面
                        const distCorner = Math.min(ix - 1, N - 2 - ix) + Math.min(iz - 1, N - 2 - iz);
                        active = distCorner >= 3;
                    }
                    baseMask[ix][iz] = active;
                    // 高區（70% 以上樓層）嚴格內縮 1 格
                    if (active && ix >= 2 && ix <= N - 3 && iz >= 2 && iz <= N - 3) {
                        upperMask[ix][iz] = true;
                    }
                }
            }

            // 鎖定 8 × 8（2 × 2 結構格）垂直貫通核心筒（ix ∈ {7, 8}, iz ∈ {7, 8}）
            const coreIx = 7;
            const coreIz = 7;
            for (let dx = 0; dx < 2; dx++) {
                for (let dz = 0; dz < 2; dz++) {
                    baseMask[coreIx + dx][coreIz + dz] = true;
                    upperMask[coreIx + dx][coreIz + dz] = true;
                }
            }
            builder.sanitizeTierMasks([baseMask, upperMask]);

            const idPrefix = 'cbd_' + info.gx + '_' + info.gz;
            const coreCx = info.centerX - C.buildableSize * 0.5 + (coreIx + 1.0) * C.moduleSize;
            const coreCz = info.centerZ - C.buildableSize * 0.5 + (coreIz + 1.0) * C.moduleSize;

            // 底層大堂門廳（完整可進入實體樓層 + 垂直核心筒貫通至頂層）
            const tier1Floors = Math.floor(totalFloors * 0.72);
            const roofY = totalFloors * fh;

            // 1 樓與 2 樓可進入大堂（含標準 1.2×2.2 入口門洞與樓板）
            for (let f = 0; f < 2; f++) {
                builder.buildGridFloorVolume({
                    idPrefix: idPrefix + '_f' + f,
                    blockOriginX: info.centerX,
                    blockOriginZ: info.centerZ,
                    baseY: f * fh,
                    floorHeight: fh,
                    mask: baseMask,
                    coreIx: coreIx,
                    coreIz: coreIz,
                    isGroundFloor: f === 0,
                    doorIx: 8,
                    doorIzNorth: 1,
                    doorIzSouth: N - 2,
                    facadeStyle: 'curtain',
                    wallMatKey: stylePick.key,
                    wallMat: stylePick.mat,
                    hasGlassCollider: false
                });
            }

            // 3 樓 ~ tier1Floors 幕牆塔身外殼（合批渲染 + 碰撞盒）
            const midBaseY = 2 * fh;
            const midH = (tier1Floors - 2) * fh;
            this._registerElement({
                id: idPrefix + '_tower_body1',
                kind: 'cbd_tower_mass',
                x: info.centerX, z: info.centerZ,
                width: 60.0, height: midH, depth: 60.0,
                baseY: midBaseY,
                matKey: stylePick.key, material: stylePick.mat,
                surfaceType: 'glass',
                blocksMovement: true, blocksBullets: true
            });

            // tier1Floors ~ totalFloors 內縮塔冠
            const topBaseY = tier1Floors * fh;
            const topH = (totalFloors - tier1Floors) * fh;
            if (topH > 0.5) {
                this._registerElement({
                    id: idPrefix + '_tower_body2',
                    kind: 'cbd_tower_crown',
                    x: info.centerX, z: info.centerZ,
                    width: 52.0, height: topH, depth: 52.0,
                    baseY: topBaseY,
                    matKey: stylePick.key, material: stylePick.mat,
                    surfaceType: 'glass',
                    blocksMovement: true, blocksBullets: true
                });
            }

            // 平頂天台（1.2m 女兒牆 + 直升機停機坪 + HVAC 空調機組 + 天線塔）
            builder.buildRooftopWithParapet({
                idPrefix: idPrefix,
                blockOriginX: info.centerX,
                blockOriginZ: info.centerZ,
                roofY: roofY,
                mask: upperMask,
                coreIx: coreIx,
                coreIz: coreIz,
                hasHvac: true,
                hasHelipad: (h1 > 0.45),
                hasAntenna: (h2 > 0.5)
            });

            // 街道層轉角入口廣場點位
            this.spawnPoints.push({
                x: info.minX + 12.0,
                y: 0.0,
                z: info.minZ + 12.0,
                sector: 'cbd_street_' + info.gx + '_' + info.gz,
                district: DISTRICT_TYPES.FINANCIAL_CBD
            });
        }

        // ====================================================================
        // 分區 [2] 高密度商住混合區（約 110 區塊，8m 十字內巷 + 4.2m 挑高商鋪 + 1.2m 外挑陽台）
        // ====================================================================

        _buildMixedCommercialBlock(info, materials, batch, builder) {
            const C = ARCHITECT_CONSTRAINTS;
            const h1 = hash2D(info.gx, info.gz, 401);
            const h2 = hash2D(info.gx, info.gz, 402);

            // 十字形 8 單位寬標準柏油內巷精準四等分可建地（68×68 扣除中央 8m 十字巷 → 四個 30×30 子地塊）
            batch.addBox('asphalt_plain', materials.asphaltPlain, info.centerX, 0.025, info.centerZ, C.buildableSize, 0.05, C.mixedInnerAlleyWidth, 0, 0);
            batch.addBox('asphalt_plain', materials.asphaltPlain, info.centerX, 0.025, info.centerZ, C.mixedInnerAlleyWidth, 0.05, C.buildableSize, 0, 0);

            const subOffsets = [
                { sx: -19.0, sz: -19.0, idx: 0 },
                { sx: +19.0, sz: -19.0, idx: 1 },
                { sx: -19.0, sz: +19.0, idx: 2 },
                { sx: +19.0, sz: +19.0, idx: 3 }
            ];

            // 層數 3 ~ 9 層，且保證相鄰子地塊屋頂高差控制在 3.6 單位（1 層）以內
            const baseFloors = 3 + Math.floor(h1 * 6); // 3 ~ 8
            const quadHeights = [];

            for (let q = 0; q < 4; q++) {
                const sub = subOffsets[q];
                const qHash = hash2D(info.gx * 2 + (q % 2), info.gz * 2 + Math.floor(q / 2), 411);
                const floors = clamp(baseFloors + (qHash > 0.5 ? 1 : 0), 3, 9);
                const subCx = info.centerX + sub.sx;
                const subCz = info.centerZ + sub.sz;
                const subW = 24.0; // 6 × 4.0 模數
                const subD = 24.0; // 6 × 4.0 模數
                const idPrefix = 'mix_' + info.gx + '_' + info.gz + '_q' + q;

                let curY = 0.0;
                for (let f = 0; f < floors; f++) {
                    const fh = (f === 0) ? C.shopFloorHeight : C.floorHeight; // 1F 挑高 4.2m，2F+ 3.6m
                    const style = (f === 0) ? 'shopfront' : 'window';
                    const wallMat = (f === 0) ? materials.concreteDark : materials.stuccoWarm;
                    const wallMatKey = (f === 0) ? 'concrete_dark' : 'stucco_warm';

                    // 樓板
                    this._registerElement({
                        id: idPrefix + '_slab_f' + f,
                        kind: 'mixed_floor_slab',
                        x: subCx, z: subCz,
                        width: subW, height: 0.3, depth: subD,
                        baseY: curY - 0.3,
                        matKey: 'concrete', material: materials.concrete,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 沿 4.0 模數生成外牆（每邊 6 個 4.0m 單元）
                    for (let m = 0; m < 6; m++) {
                        const offset = -10.0 + m * 4.0;
                        const northStyle = (f === 0 && m === 2) ? 'door' : style;
                        const southStyle = (f === 0 && m === 3) ? 'door' : style;

                        builder.buildFacadeModule(idPrefix + '_n_' + f + '_' + m, subCx + offset, curY, subCz - 12.0, 'x', fh, wallMatKey, wallMat, northStyle, false);
                        builder.buildFacadeModule(idPrefix + '_s_' + f + '_' + m, subCx + offset, curY, subCz + 12.0, 'x', fh, wallMatKey, wallMat, southStyle, false);
                        builder.buildFacadeModule(idPrefix + '_w_' + f + '_' + m, subCx - 12.0, curY, subCz + offset, 'z', fh, wallMatKey, wallMat, style, false);
                        builder.buildFacadeModule(idPrefix + '_e_' + f + '_' + m, subCx + 12.0, curY, subCz + offset, 'z', fh, wallMatKey, wallMat, style, false);

                        // 二層以上規則排列 1.2 單位深的外挑混凝土陽台、金屬護欄與冷氣室外機位
                        if (f >= 1 && (m === 1 || m === 4)) {
                            const balcZ = subCz + 12.0 + C.balconyDepth * 0.5;
                            this._registerElement({
                                id: idPrefix + '_balc_' + f + '_' + m,
                                kind: 'cantilever_balcony',
                                x: subCx + offset, z: balcZ,
                                width: 3.6, height: 0.22, depth: C.balconyDepth,
                                baseY: curY,
                                matKey: 'concrete', material: materials.concrete,
                                surfaceType: 'concrete',
                                blocksMovement: true, blocksBullets: true
                            });
                            // 陽台金屬護欄
                            batch.addBox('dark_steel', materials.darkSteel, subCx + offset, curY + 0.55, subCz + 12.0 + C.balconyDepth - 0.06, 3.6, 1.1, 0.08);
                            // 冷氣室外機位
                            batch.addBox('tech_white', materials.techWhite, subCx + offset + 1.2, curY + 0.45, subCz + 12.0 + 0.42, 0.85, 0.62, 0.35);
                        }
                    }

                    // 四角 0.6 × 0.6 鋼筋混凝土承重柱
                    const corners = [[-12.0, -12.0], [12.0, -12.0], [-12.0, 12.0], [12.0, 12.0]];
                    for (let c = 0; c < 4; c++) {
                        batch.addBox('concrete_dark', materials.concreteDark, subCx + corners[c][0], curY + fh * 0.5, subCz + corners[c][1], C.columnSize, fh, C.columnSize);
                    }

                    curY += fh;
                }

                // 屋頂樓板與 1.2m 女兒牆
                this._registerElement({
                    id: idPrefix + '_roof',
                    kind: 'mixed_roof_slab',
                    x: subCx, z: subCz,
                    width: subW, height: 0.32, depth: subD,
                    baseY: curY - 0.32,
                    matKey: 'concrete', material: materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });
                batch.addBox('concrete', materials.concrete, subCx, curY + 0.6, subCz - 11.8, subW, 1.2, 0.4);
                batch.addBox('concrete', materials.concrete, subCx, curY + 0.6, subCz + 11.8, subW, 1.2, 0.4);
                batch.addBox('concrete', materials.concrete, subCx - 11.8, curY + 0.6, subCz, 0.4, 1.2, subD);
                batch.addBox('concrete', materials.concrete, subCx + 11.8, curY + 0.6, subCz, 0.4, 1.2, subD);

                // 外部消防鐵梯（直通屋頂，方便立體轉移）
                const ladderX = subCx - 12.35;
                const ladderZ = subCz;
                batch.addBox('dark_steel', materials.darkSteel, ladderX, curY * 0.5, ladderZ - 0.35, 0.12, curY + 1.2, 0.12);
                batch.addBox('dark_steel', materials.darkSteel, ladderX, curY * 0.5, ladderZ + 0.35, 0.12, curY + 1.2, 0.12);
                for (let ry = 0.4; ry <= curY + 0.8; ry += 0.4) {
                    batch.addBox('dark_steel', materials.darkSteel, ladderX, ry, ladderZ, 0.1, 0.06, 0.7);
                }

                quadHeights.push({ cx: subCx, cz: subCz, roofY: curY });
            }

            // 相鄰建築屋頂高度差 ≤ 3.6 單位時，架設屋頂連通消防鐵梯橋（方便玩家與 AI 屋頂跳躍轉移）
            if (quadHeights.length >= 2) {
                const q0 = quadHeights[0];
                const q1 = quadHeights[1];
                const lowY = Math.min(q0.roofY, q1.roofY);
                const highY = Math.max(q0.roofY, q1.roofY);
                if (highY - lowY <= 3.65) {
                    const midY = (lowY + highY) * 0.5;
                    const slopeAng = Math.atan2(q1.roofY - q0.roofY, 14.0);
                    this._registerElement({
                        id: 'mix_' + info.gx + '_' + info.gz + '_roof_bridge',
                        kind: 'rooftop_catwalk_bridge',
                        x: info.centerX, z: q0.cz,
                        width: 14.0, height: 0.22, depth: 2.0,
                        baseY: midY,
                        rotY: 0,
                        matKey: 'dark_steel', material: materials.darkSteel,
                        surfaceType: 'steel',
                        blocksMovement: true, blocksBullets: true,
                        ramp: {
                            axis: 'x',
                            start: info.centerX - 7.0,
                            end: info.centerX + 7.0,
                            startY: q0.roofY,
                            endY: q1.roofY
                        }
                    });
                    if (Math.abs(slopeAng) > 1e-4) {
                        batch.addBox('dark_steel', materials.darkSteel, info.centerX, midY + 0.12, q0.cz, 14.0, 0.16, 2.0);
                    }
                }
            }

            if (h2 > 0.35) {
                this.spawnPoints.push({
                    x: info.centerX,
                    y: 0.0,
                    z: info.centerZ,
                    sector: 'mixed_alley_' + info.gx + '_' + info.gz,
                    district: DISTRICT_TYPES.MIXED_COMMERCIAL
                });
            }
        }

        // ====================================================================
        // 分區 [3] 現代科技園區與退台式公寓（約 80 區塊，每 3 層退縮 + 下沉中庭 + 15° 車庫坡道）
        // ====================================================================

        _buildTechTerracedBlock(info, materials, batch, builder) {
            const C = ARCHITECT_CONSTRAINTS;
            const N = C.structuralCells; // 17
            const h1 = hash2D(info.gx, info.gz, 501);
            const h2 = hash2D(info.gx, info.gz, 502);

            // 層數 6 ~ 14 層（高度 21.6 ~ 50.4 單位）
            const totalFloors = 6 + Math.floor(h1 * 9);
            const fh = C.floorHeight; // 3.6
            const idPrefix = 'tech_' + info.gx + '_' + info.gz;

            // 中央幾何下沉中庭（x ∈ [-10, +10], z ∈ [-10, +10]）與花崗岩花壇、玻璃採光井
            batch.addBox('concrete_dark', materials.concreteDark, info.centerX, 0.05, info.centerZ, 22.0, 0.1, 22.0);
            // 花崗岩花壇
            this._registerElement({
                id: idPrefix + '_planter_w',
                kind: 'granite_planter',
                x: info.centerX - 6.0, z: info.centerZ,
                width: 3.2, height: 0.65, depth: 8.0,
                baseY: 0.0,
                matKey: 'concrete_dark', material: materials.concreteDark,
                surfaceType: 'concrete',
                blocksMovement: true, blocksBullets: true
            });
            // 玻璃採光井（Skylight Well）
            this._registerElement({
                id: idPrefix + '_skylight',
                kind: 'glass_skylight',
                x: info.centerX + 6.0, z: info.centerZ,
                width: 4.0, height: 0.85, depth: 6.0,
                baseY: 0.0,
                matKey: 'tinted_glass', material: materials.tintedGlass,
                surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });

            // 精準 15 度傾角地下車庫坡道（tan(15°) ≈ 0.26795，水平長 14.0m 下降 3.75m）
            const rampAngleRad = (C.garageRampAngleDeg * Math.PI) / 180.0;
            const rampLen = 14.0;
            const rampDrop = Math.tan(rampAngleRad) * rampLen;
            const rampX = info.centerX;
            const rampZ = info.centerZ + 22.0;
            this._registerElement({
                id: idPrefix + '_garage_ramp',
                kind: 'garage_ramp_15deg',
                x: rampX, z: rampZ,
                width: 4.8, height: 0.3, depth: rampLen,
                baseY: -rampDrop * 0.5,
                rotX: rampAngleRad,
                matKey: 'asphalt_plain', material: materials.asphaltPlain,
                surfaceType: 'concrete',
                blocksMovement: true, blocksBullets: true,
                ramp: {
                    axis: 'z',
                    start: rampZ - rampLen * 0.5,
                    end: rampZ + rampLen * 0.5,
                    startY: 0.0,
                    endY: -rampDrop
                }
            });

            // 建構南北兩棟現代主義退台建築：每隔 3 層（10.8 單位）嚴格沿 4.0 網格向內退縮一格
            const numTiers = Math.ceil(totalFloors / C.setbackIntervalFloors);
            const tierMasks = [];
            for (let t = 0; t < numTiers; t++) {
                const mask = Array.from({ length: N }, () => new Array(N).fill(false));
                const inset = t; // 每 3 層向內退縮 1 格（4.0 單位）
                for (let ix = 1 + inset; ix <= N - 2 - inset; ix++) {
                    // 北棟 (iz ∈ [1+inset .. 5]) 與南棟 (iz ∈ [11 .. 15-inset])
                    for (let iz = 1 + inset; iz <= 5; iz++) {
                        mask[ix][iz] = true;
                    }
                    for (let iz = 11; iz <= N - 2 - inset; iz++) {
                        mask[ix][iz] = true;
                    }
                }
                tierMasks.push(mask);
            }
            builder.sanitizeTierMasks(tierMasks);

            // 逐層建構退台量體與 1.1m 鋼化玻璃露台護欄
            for (let f = 0; f < totalFloors; f++) {
                const tierIdx = Math.min(numTiers - 1, Math.floor(f / C.setbackIntervalFloors));
                const mask = tierMasks[tierIdx];
                const lowerMask = (f > 0 && (f % C.setbackIntervalFloors === 0) && tierIdx > 0)
                    ? tierMasks[tierIdx - 1]
                    : null;

                builder.buildGridFloorVolume({
                    idPrefix: idPrefix + '_f' + f,
                    blockOriginX: info.centerX,
                    blockOriginZ: info.centerZ,
                    baseY: f * fh,
                    floorHeight: fh,
                    mask: mask,
                    lowerMask: lowerMask,
                    addTerraceRailings: Boolean(lowerMask),
                    coreIx: 7,
                    coreIz: 2,
                    isGroundFloor: f === 0,
                    doorIx: 8,
                    doorIzNorth: 5,
                    doorIzSouth: 11,
                    facadeStyle: 'window',
                    wallMatKey: 'tech_white',
                    wallMat: materials.techWhite,
                    hasGlassCollider: false
                });
            }

            // 頂層天台與女兒牆
            const topMask = tierMasks[numTiers - 1];
            builder.buildRooftopWithParapet({
                idPrefix: idPrefix,
                blockOriginX: info.centerX,
                blockOriginZ: info.centerZ,
                roofY: totalFloors * fh,
                mask: topMask,
                coreIx: 7,
                coreIz: 2,
                hasHvac: true,
                hasHelipad: false,
                hasAntenna: (h2 > 0.65)
            });

            this.spawnPoints.push({
                x: info.centerX,
                y: 0.0,
                z: info.centerZ,
                sector: 'tech_atrium_' + info.gx + '_' + info.gz,
                district: DISTRICT_TYPES.TECH_TERRACED
            });
        }

        // ====================================================================
        // 分區 [4] 臨海自動化貨櫃港口與工業倉儲區（約 70 區塊，西側 gx <= 3）
        // ====================================================================

        _buildContainerPortBlock(info, materials, batch) {
            const C = ARCHITECT_CONSTRAINTS;
            const h1 = hash2D(info.gx, info.gz, 601);
            const h2 = hash2D(info.gx, info.gz, 602);
            const idPrefix = 'port_' + info.gx + '_' + info.gz;

            // 沿海硬化混凝土地坪碼頭（gx <= 1）與內側重工業廠房區（gx >= 2）
            if (info.gx <= 1) {
                // 1. 硬化混凝土地坪碼頭
                batch.addBox('concrete', materials.concrete, info.centerX, 0.04, info.centerZ, 88.0, 0.08, 88.0);

                // 2. 標準化 ISO 40呎貨櫃陣列（長 12.0 × 寬 2.4 × 高 2.6，排間精確 3.2m 戰術通道，垂直堆疊最多 4 層）
                // 排間中心距 = 2.4 + 3.2 = 5.6 單位
                const cSpec = CONTAINER_SPECS[0];
                const rowPitchX = cSpec.width + C.containerAisleWidth; // 5.6
                const numRows = 4;
                const startRowX = info.centerX - ((numRows - 1) * rowPitchX) * 0.5;
                const baysZ = [-22.0, -7.0, +8.0, +23.0];

                for (let r = 0; r < numRows; r++) {
                    const rx = startRowX + r * rowPitchX;
                    for (let b = 0; b < baysZ.length; b++) {
                        const bz = info.centerZ + baysZ[b];
                        const stackHash = hash2D(info.gx * 10 + r, info.gz * 10 + b, 615);
                        if (stackHash < 0.14) continue; // 留出戰術缺口
                        const stackCount = 1 + Math.floor(stackHash * C.containerMaxStack); // 1 ~ 4 層
                        const colorHex = CONTAINER_PALETTE[(r + b + info.gx + info.gz) % CONTAINER_PALETTE.length];

                        for (let tier = 0; tier < stackCount; tier++) {
                            const baseY = tier * cSpec.height;
                            this._registerElement({
                                id: idPrefix + '_cnt_' + r + '_' + b + '_' + tier,
                                kind: 'iso_40ft_container',
                                x: rx, z: bz,
                                width: cSpec.width,
                                height: cSpec.height,
                                depth: cSpec.depth,
                                baseY: baseY,
                                matKey: 'container_metal',
                                material: materials.containerMetal,
                                colorHex: colorHex,
                                surfaceType: 'steel',
                                blocksMovement: true,
                                blocksBullets: true
                            });
                        }
                    }
                }

                // 3. 橫跨軌道（軌距 24 單位）的藍色門式起重機（龍門吊，狙擊高台 y = 13.65）
                if (h1 > 0.35) {
                    const gauge = C.gantryRailGauge; // 24.0
                    const halfGauge = gauge * 0.5;   // 12.0
                    const craneZ = info.centerZ + (h2 - 0.5) * 26.0;
                    const deckY = 13.65;

                    // 兩側門腿（4 根藍色重型鋼腿落地）
                    const legs = [
                        [-halfGauge, -5.0],
                        [-halfGauge, +5.0],
                        [+halfGauge, -5.0],
                        [+halfGauge, +5.0]
                    ];
                    for (let l = 0; l < 4; l++) {
                        this._registerElement({
                            id: idPrefix + '_gantry_leg_' + l,
                            kind: 'gantry_crane_leg',
                            x: info.centerX + legs[l][0],
                            z: craneZ + legs[l][1],
                            width: 0.9, height: deckY, depth: 0.9,
                            baseY: 0.0,
                            matKey: 'gantry_blue', material: materials.gantryBlue,
                            surfaceType: 'steel',
                            blocksMovement: true, blocksBullets: true
                        });
                    }

                    // 地面雙軌鋼軌
                    batch.addBox('dark_steel', materials.darkSteel, info.centerX - halfGauge, 0.08, info.centerZ, 0.25, 0.16, 84.0);
                    batch.addBox('dark_steel', materials.darkSteel, info.centerX + halfGauge, 0.08, info.centerZ, 0.25, 0.16, 84.0);

                    // 龍門吊主橋架與狙擊高台（y = 13.65）
                    this._registerElement({
                        id: idPrefix + '_gantry_bridge',
                        kind: 'gantry_sniper_deck',
                        x: info.centerX, z: craneZ,
                        width: gauge + 8.0, height: 0.45, depth: 4.2,
                        baseY: deckY - 0.45,
                        matKey: 'gantry_blue', material: materials.gantryBlue,
                        surfaceType: 'steel',
                        blocksMovement: true, blocksBullets: true
                    });
                    // 橋架兩側護欄
                    batch.addBox('gantry_blue', materials.gantryBlue, info.centerX, deckY + 0.55, craneZ - 2.0, gauge + 8.0, 1.1, 0.12);
                    batch.addBox('gantry_blue', materials.gantryBlue, info.centerX, deckY + 0.55, craneZ + 2.0, gauge + 8.0, 1.1, 0.12);

                    // 登高直梯碰撞斜坡（從地面直達 y = 13.65 狙擊平台）
                    this._registerElement({
                        id: idPrefix + '_gantry_ladder_ramp',
                        kind: 'gantry_access_ramp',
                        x: info.centerX - halfGauge - 1.2, z: craneZ,
                        width: 1.2, height: 0.25, depth: 12.0,
                        baseY: deckY * 0.5,
                        matKey: 'dark_steel', material: materials.darkSteel,
                        surfaceType: 'steel',
                        blocksMovement: true, blocksBullets: true,
                        ramp: {
                            axis: 'z',
                            start: craneZ - 6.0,
                            end: craneZ + 6.0,
                            startY: 0.0,
                            endY: deckY
                        }
                    });

                    this.spawnPoints.push({
                        x: info.centerX,
                        y: deckY,
                        z: craneZ,
                        sector: 'gantry_sniper_deck',
                        district: DISTRICT_TYPES.CONTAINER_PORT
                    });
                }

                this.spawnPoints.push({
                    x: info.centerX,
                    y: 0.0,
                    z: info.centerZ,
                    sector: 'port_aisle_' + info.gx + '_' + info.gz,
                    district: DISTRICT_TYPES.CONTAINER_PORT
                });
                return;
            }

            // 內側重工業廠房區（gx >= 2）：佔地 60 × 40 單位的雙坡屋頂彩鋼廠房
            const whW = C.warehouseWidth; // 60.0
            const whD = C.warehouseDepth; // 40.0
            const eaveH = 9.6;
            const ridgeRise = 2.6;
            const groundY = this._getGroundHeight(info.centerX, info.centerZ);

            // 廠房混凝土地坪
            this._registerElement({
                id: idPrefix + '_wh_floor',
                kind: 'warehouse_floor',
                x: info.centerX, z: info.centerZ,
                width: whW, height: 0.25, depth: whD,
                baseY: groundY - 0.15,
                matKey: 'concrete', material: materials.concrete,
                surfaceType: 'concrete',
                blocksMovement: true, blocksBullets: true
            });

            // 東西兩側彩鋼外牆（各留 6m 寬 × 4.8m 高標準捲簾大門洞口）
            const sideHalfD = (whD - 6.0) * 0.5; // 17.0
            for (let s = -1; s <= 1; s += 2) {
                const wx = info.centerX + s * (whW * 0.5);
                this._registerElement({
                    id: idPrefix + '_wh_wall_n_' + s,
                    kind: 'warehouse_wall',
                    x: wx, z: info.centerZ - (3.0 + sideHalfD * 0.5),
                    width: 0.4, height: eaveH, depth: sideHalfD,
                    baseY: groundY,
                    matKey: 'warehouse_steel', material: materials.warehouseSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true
                });
                this._registerElement({
                    id: idPrefix + '_wh_wall_s_' + s,
                    kind: 'warehouse_wall',
                    x: wx, z: info.centerZ + (3.0 + sideHalfD * 0.5),
                    width: 0.4, height: eaveH, depth: sideHalfD,
                    baseY: groundY,
                    matKey: 'warehouse_steel', material: materials.warehouseSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true
                });
                // 捲簾大門上方門楣
                this._registerElement({
                    id: idPrefix + '_wh_door_head_' + s,
                    kind: 'warehouse_wall',
                    x: wx, z: info.centerZ,
                    width: 0.4, height: eaveH - 4.8, depth: 6.0,
                    baseY: groundY + 4.8,
                    matKey: 'warehouse_steel', material: materials.warehouseSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true
                });
            }

            // 南北兩側山牆
            for (let s = -1; s <= 1; s += 2) {
                const wz = info.centerZ + s * (whD * 0.5);
                this._registerElement({
                    id: idPrefix + '_wh_gable_' + s,
                    kind: 'warehouse_wall',
                    x: info.centerX, z: wz,
                    width: whW, height: eaveH, depth: 0.4,
                    baseY: groundY,
                    matKey: 'warehouse_steel', material: materials.warehouseSteel,
                    surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: true
                });
            }

            // 內部整齊排列的工字鋼立柱（間距 12m）
            for (let px = -24.0; px <= 24.0; px += 12.0) {
                for (let pz = -12.0; pz <= 12.0; pz += 24.0) {
                    batch.addBox('dark_steel', materials.darkSteel, info.centerX + px, groundY + eaveH * 0.5, info.centerZ + pz, 0.5, eaveH, 0.5);
                }
            }

            // 二層鋼格柵維修天橋（y = groundY + 4.8）與登橋斜坡
            const catwalkY = groundY + 4.8;
            this._registerElement({
                id: idPrefix + '_wh_catwalk',
                kind: 'warehouse_catwalk',
                x: info.centerX, z: info.centerZ - 14.0,
                width: whW - 4.0, height: 0.22, depth: 3.2,
                baseY: catwalkY - 0.22,
                matKey: 'dark_steel', material: materials.darkSteel,
                surfaceType: 'steel',
                blocksMovement: true, blocksBullets: true
            });
            batch.addBox('dark_steel', materials.darkSteel, info.centerX, catwalkY + 0.55, info.centerZ - 12.45, whW - 4.0, 1.1, 0.1);

            this._registerElement({
                id: idPrefix + '_wh_catwalk_ramp',
                kind: 'warehouse_catwalk_ramp',
                x: info.centerX - 22.0, z: info.centerZ - 8.0,
                width: 2.0, height: 0.22, depth: 10.0,
                baseY: groundY + 2.4,
                matKey: 'dark_steel', material: materials.darkSteel,
                surfaceType: 'steel',
                blocksMovement: true, blocksBullets: true,
                ramp: {
                    axis: 'z',
                    start: info.centerZ - 3.0,
                    end: info.centerZ - 13.0,
                    startY: groundY,
                    endY: catwalkY
                }
            });

            // 雙坡屋頂彩鋼屋面（北坡與南坡）
            const halfSlopeD = Math.hypot(whD * 0.5 + 0.6, ridgeRise);
            const roofAngle = Math.atan2(ridgeRise, whD * 0.5);
            batch.addBox('warehouse_steel', materials.warehouseSteel, info.centerX, groundY + eaveH + ridgeRise * 0.5, info.centerZ - whD * 0.25, whW + 1.2, 0.26, halfSlopeD, 0, +roofAngle);
            batch.addBox('warehouse_steel', materials.warehouseSteel, info.centerX, groundY + eaveH + ridgeRise * 0.5, info.centerZ + whD * 0.25, whW + 1.2, 0.26, halfSlopeD, 0, -roofAngle);

            this.spawnPoints.push({
                x: info.centerX,
                y: groundY,
                z: info.centerZ,
                sector: 'warehouse_interior_' + info.gx + '_' + info.gz,
                district: DISTRICT_TYPES.CONTAINER_PORT
            });
        }

        // ====================================================================
        // 分區 [5] 都市高架橋與立體交通樞紐網（X = ±500, Z = ±500，高 10.8m）
        // ====================================================================

        _buildUrbanViaductNetwork(materials, batch) {
            const C = ARCHITECT_CONSTRAINTS;
            const deckY = C.viaductHeight;          // 10.8
            const deckW = C.viaductWidth;           // 16.0
            const barrierH = C.viaductBarrierHeight;// 1.1
            const pierStep = C.viaductPierSpacing;  // 32.0（8 個結構模數）
            const rampStep = C.viaductRampSpacing;  // 300.0
            const axes = [-500.0, 500.0];           // 對齊網格 gx=4,15 與 gz=4,15 中心線（對應地圖座標 500, 1500）

            // 1. 南北向兩條高架快速路（X = -500, X = +500）與東西向兩條高架快速路（Z = -500, Z = +500）
            for (let a = 0; a < axes.length; a++) {
                const fixedCoord = axes[a];

                // 分段註冊橋面碰撞體（每段 100 單位）與兩側 1.1m 防撞護欄
                for (let segStart = -1000.0; segStart < 1000.0; segStart += 100.0) {
                    const segMid = segStart + 50.0;

                    // 南北向高架（X = fixedCoord）
                    this._registerElement({
                        id: 'viaduct_ns_deck_' + Math.round(fixedCoord) + '_' + Math.round(segMid),
                        kind: 'viaduct_deck',
                        x: fixedCoord, z: segMid,
                        width: deckW, height: 0.65, depth: 100.0,
                        baseY: deckY - 0.65,
                        matKey: 'asphalt', material: materials.asphalt,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });
                    // 兩側 1.1m 防撞護欄
                    this._registerElement({
                        id: 'viaduct_ns_bar_w_' + Math.round(fixedCoord) + '_' + Math.round(segMid),
                        kind: 'viaduct_barrier',
                        x: fixedCoord - (deckW * 0.5 - 0.25), z: segMid,
                        width: 0.5, height: barrierH, depth: 100.0,
                        baseY: deckY,
                        matKey: 'concrete', material: materials.concrete,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });
                    this._registerElement({
                        id: 'viaduct_ns_bar_e_' + Math.round(fixedCoord) + '_' + Math.round(segMid),
                        kind: 'viaduct_barrier',
                        x: fixedCoord + (deckW * 0.5 - 0.25), z: segMid,
                        width: 0.5, height: barrierH, depth: 100.0,
                        baseY: deckY,
                        matKey: 'concrete', material: materials.concrete,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 東西向高架（Z = fixedCoord）
                    this._registerElement({
                        id: 'viaduct_ew_deck_' + Math.round(fixedCoord) + '_' + Math.round(segMid),
                        kind: 'viaduct_deck',
                        x: segMid, z: fixedCoord,
                        width: 100.0, height: 0.65, depth: deckW,
                        baseY: deckY - 0.65,
                        matKey: 'asphalt', material: materials.asphalt,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });
                    this._registerElement({
                        id: 'viaduct_ew_bar_n_' + Math.round(fixedCoord) + '_' + Math.round(segMid),
                        kind: 'viaduct_barrier',
                        x: segMid, z: fixedCoord - (deckW * 0.5 - 0.25),
                        width: 100.0, height: barrierH, depth: 0.5,
                        baseY: deckY,
                        matKey: 'concrete', material: materials.concrete,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });
                    this._registerElement({
                        id: 'viaduct_ew_bar_s_' + Math.round(fixedCoord) + '_' + Math.round(segMid),
                        kind: 'viaduct_barrier',
                        x: segMid, z: fixedCoord + (deckW * 0.5 - 0.25),
                        width: 100.0, height: barrierH, depth: 0.5,
                        baseY: deckY,
                        matKey: 'concrete', material: materials.concrete,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });
                }

                // 2. 每隔 32 單位（8 個結構模數）在橋面中央隔離帶正下方精準立起一根 T 型鋼筋混凝土橋墩
                for (let along = -960.0; along <= 960.0; along += pierStep) {
                    // 南北向橋墩（避開與東西向高架正交重疊點）
                    if (Math.abs(Math.abs(along) - 500.0) > 12.0) {
                        this._registerElement({
                            id: 'viaduct_ns_pier_' + Math.round(fixedCoord) + '_' + Math.round(along),
                            kind: 'viaduct_t_pier',
                            x: fixedCoord, z: along,
                            width: 1.8, height: deckY - 1.4, depth: 2.2,
                            baseY: 0.0,
                            matKey: 'concrete_dark', material: materials.concreteDark,
                            surfaceType: 'concrete',
                            blocksMovement: true, blocksBullets: true
                        });
                        // T 型蓋樑（橫向托住 16m 橋面）
                        batch.addBox('concrete_dark', materials.concreteDark, fixedCoord, deckY - 1.0, along, deckW - 1.2, 1.1, 2.4);
                    }

                    // 東西向橋墩
                    if (Math.abs(Math.abs(along) - 500.0) > 12.0) {
                        this._registerElement({
                            id: 'viaduct_ew_pier_' + Math.round(fixedCoord) + '_' + Math.round(along),
                            kind: 'viaduct_t_pier',
                            x: along, z: fixedCoord,
                            width: 2.2, height: deckY - 1.4, depth: 1.8,
                            baseY: 0.0,
                            matKey: 'concrete_dark', material: materials.concreteDark,
                            surfaceType: 'concrete',
                            blocksMovement: true, blocksBullets: true
                        });
                        // T 型蓋樑
                        batch.addBox('concrete_dark', materials.concreteDark, along, deckY - 1.0, fixedCoord, 2.4, 1.1, deckW - 1.2);
                    }
                }

                // 3. 每隔 300 單位設置標準坡度上下匝道（與 09 號模組 evaluateViaductElevation 逐位元一致）
                const rampCenters = [-600.0, -300.0, 0.0, 300.0, 600.0];
                const rampLen = 72.0; // 10.8 / 72.0 = 0.15 標準 15% 匝道坡度
                const rampSlope = Math.atan2(deckY, rampLen);

                for (let r = 0; r < rampCenters.length; r++) {
                    const rc = rampCenters[r];
                    if (Math.abs(Math.abs(rc) - 500.0) < 90.0) continue; // 避開立交樞紐主體

                    // 南北向高架東側匝道（x = fixedCoord + 10.5）
                    const nsRampX = fixedCoord + 10.5;
                    this._registerElement({
                        id: 'viaduct_ns_ramp_' + Math.round(fixedCoord) + '_' + r,
                        kind: 'viaduct_ramp',
                        x: nsRampX, z: rc,
                        width: 5.0, height: 0.4, depth: rampLen,
                        baseY: deckY * 0.5 - 0.2,
                        rotX: -rampSlope,
                        matKey: 'asphalt_plain', material: materials.asphaltPlain,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true,
                        ramp: {
                            axis: 'z',
                            start: rc - rampLen * 0.5,
                            end: rc + rampLen * 0.5,
                            startY: 0.0,
                            endY: deckY
                        }
                    });
                    // 匝道高架端接駁平台（確保與主橋面無縫銜接，絕不懸空斷裂）
                    this._registerElement({
                        id: 'viaduct_ns_ramp_join_' + Math.round(fixedCoord) + '_' + r,
                        kind: 'viaduct_ramp_landing',
                        x: fixedCoord + 9.0, z: rc + rampLen * 0.5,
                        width: 4.0, height: 0.4, depth: 6.0,
                        baseY: deckY - 0.4,
                        matKey: 'asphalt_plain', material: materials.asphaltPlain,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 東西向高架南側匝道（z = fixedCoord + 10.5）
                    const ewRampZ = fixedCoord + 10.5;
                    this._registerElement({
                        id: 'viaduct_ew_ramp_' + Math.round(fixedCoord) + '_' + r,
                        kind: 'viaduct_ramp',
                        x: rc, z: ewRampZ,
                        width: rampLen, height: 0.4, depth: 5.0,
                        baseY: deckY * 0.5 - 0.2,
                        matKey: 'asphalt_plain', material: materials.asphaltPlain,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true,
                        ramp: {
                            axis: 'x',
                            start: rc - rampLen * 0.5,
                            end: rc + rampLen * 0.5,
                            startY: 0.0,
                            endY: deckY
                        }
                    });
                    batch.addBox('asphalt_plain', materials.asphaltPlain, rc, deckY * 0.5 - 0.2, ewRampZ, Math.hypot(rampLen, deckY), 0.4, 5.0, 0, 0);
                    this._registerElement({
                        id: 'viaduct_ew_ramp_join_' + Math.round(fixedCoord) + '_' + r,
                        kind: 'viaduct_ramp_landing',
                        x: rc + rampLen * 0.5, z: fixedCoord + 9.0,
                        width: 6.0, height: 0.4, depth: 4.0,
                        baseY: deckY - 0.4,
                        matKey: 'asphalt_plain', material: materials.asphaltPlain,
                        surfaceType: 'concrete',
                        blocksMovement: true, blocksBullets: true
                    });

                    // 高架橋面戰術出生點
                    this.spawnPoints.push({
                        x: fixedCoord,
                        y: deckY,
                        z: rc,
                        sector: 'viaduct_deck_' + Math.round(fixedCoord) + '_' + Math.round(rc),
                        district: DISTRICT_TYPES.VIADUCT_CORRIDOR
                    });
                }
            }
        }

        _buildViaductUnderBlock(info, materials, batch, builder) {
            // 高架橋下方（y = 10.8m 以下）配置淨空高度 ≤ 7.2m（2 層）的市政變電站／公交調度站，絕不與橋底穿模
            const idPrefix = 'vunder_' + info.gx + '_' + info.gz;
            const isNsViaduct = (info.gx === 4 || info.gx === 15);
            const offsetX = isNsViaduct ? 22.0 : 0.0;
            const offsetZ = isNsViaduct ? 0.0 : 22.0;

            this._registerElement({
                id: idPrefix + '_depot',
                kind: 'viaduct_sub_station',
                x: info.centerX + offsetX,
                z: info.centerZ + offsetZ,
                width: 16.0, height: 5.4, depth: 16.0,
                baseY: 0.0,
                matKey: 'concrete_dark', material: materials.concreteDark,
                surfaceType: 'concrete',
                blocksMovement: true, blocksBullets: true
            });
        }

        // ====================================================================
        // 分區 [6] 市政中心廣場（八角形乾涸噴水池 / 戰時防爆沙包工事 / 野戰醫療帳篷 / 軍事路障）
        // ====================================================================

        _buildCivicCenterPlazaBlock(info, materials, batch) {
            const idPrefix = 'plaza_' + info.gx + '_' + info.gz;

            // 1. 嚴格對稱硬質花崗岩鋪裝廣場（68 × 68 可建地）
            batch.addBox('sidewalk', materials.sidewalk, info.centerX, 0.06, info.centerZ, 68.0, 0.12, 68.0);

            // 2. 中央八角形乾涸噴水池（外池壁 1.0m 高可作環形掩體）
            const fountainR = 11.0;
            for (let seg = 0; seg < 8; seg++) {
                const ang = (seg * Math.PI) / 4.0;
                const wx = info.centerX + Math.cos(ang) * fountainR;
                const wz = info.centerZ + Math.sin(ang) * fountainR;
                this._registerElement({
                    id: idPrefix + '_fountain_wall_' + seg,
                    kind: 'octagonal_fountain_rim',
                    x: wx, z: wz,
                    width: 1.1, height: 1.05, depth: 9.2,
                    baseY: 0.0,
                    rotY: -ang,
                    matKey: 'concrete', material: materials.concrete,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });
            }
            // 噴水池中央雕像基座
            this._registerElement({
                id: idPrefix + '_fountain_pedestal',
                kind: 'fountain_pedestal',
                x: info.centerX, z: info.centerZ,
                width: 3.6, height: 2.8, depth: 3.6,
                baseY: 0.0,
                matKey: 'concrete_dark', material: materials.concreteDark,
                surfaceType: 'concrete',
                blocksMovement: true, blocksBullets: true
            });

            // 3. 四隅戰時防爆沙包工事（L 型胸牆掩體）
            const bunkerOffsets = [
                [-20.0, -20.0],
                [+20.0, -20.0],
                [-20.0, +20.0],
                [+20.0, +20.0]
            ];
            for (let b = 0; b < 4; b++) {
                const bx = info.centerX + bunkerOffsets[b][0];
                const bz = info.centerZ + bunkerOffsets[b][1];
                const sx = bunkerOffsets[b][0] > 0 ? -1 : 1;
                const sz = bunkerOffsets[b][1] > 0 ? -1 : 1;

                this._registerElement({
                    id: idPrefix + '_sandbag_x_' + b,
                    kind: 'sandbag_bunker',
                    x: bx + sx * 2.2, z: bz,
                    width: 5.2, height: 1.15, depth: 0.95,
                    baseY: 0.0,
                    matKey: 'sandbag', material: materials.sandbag,
                    surfaceType: 'dirt',
                    blocksMovement: true, blocksBullets: true
                });
                this._registerElement({
                    id: idPrefix + '_sandbag_z_' + b,
                    kind: 'sandbag_bunker',
                    x: bx, z: bz + sz * 2.2,
                    width: 0.95, height: 1.15, depth: 5.2,
                    baseY: 0.0,
                    matKey: 'sandbag', material: materials.sandbag,
                    surfaceType: 'dirt',
                    blocksMovement: true, blocksBullets: true
                });
            }

            // 4. 臨時野戰醫療帳篷（南北兩側對稱配置）
            for (let t = -1; t <= 1; t += 2) {
                const tz = info.centerZ + t * 22.0;
                // 帳篷鋼管支架與橄欖綠帆布頂棚（兩側敞開可穿行）
                batch.addBox('tent_olive', materials.tentOlive, info.centerX, 3.2, tz, 10.0, 0.25, 6.4);
                batch.addBox('tent_olive', materials.tentOlive, info.centerX, 2.0, tz - 3.1, 10.0, 2.4, 0.16);
                batch.addBox('tent_olive', materials.tentOlive, info.centerX, 2.0, tz + 3.1, 10.0, 2.4, 0.16);
                // 醫療物資箱掩體
                this._registerElement({
                    id: idPrefix + '_med_crate_' + t,
                    kind: 'medical_supply_crate',
                    x: info.centerX - 2.4, z: tz,
                    width: 1.8, height: 1.1, depth: 1.4,
                    baseY: 0.0,
                    matKey: 'tech_white', material: materials.techWhite,
                    surfaceType: 'wood',
                    blocksMovement: true, blocksBullets: true
                });
            }

            // 5. 四向標準化軍事路障（澤西護欄 / 拒馬）
            const roadBarriers = [
                { x: info.centerX - 28.0, z: info.centerZ - 3.5, rotY: 0.08 },
                { x: info.centerX + 28.0, z: info.centerZ + 3.5, rotY: -0.08 },
                { x: info.centerX - 3.5, z: info.centerZ - 28.0, rotY: Math.PI * 0.5 + 0.08 },
                { x: info.centerX + 3.5, z: info.centerZ + 28.0, rotY: Math.PI * 0.5 - 0.08 }
            ];
            for (let rb = 0; rb < roadBarriers.length; rb++) {
                this._registerElement({
                    id: idPrefix + '_mil_barrier_' + rb,
                    kind: 'military_roadblock',
                    x: roadBarriers[rb].x,
                    z: roadBarriers[rb].z,
                    width: 1.1, height: 1.25, depth: 4.4,
                    baseY: 0.0,
                    rotY: roadBarriers[rb].rotY,
                    matKey: 'concrete_dark', material: materials.concreteDark,
                    surfaceType: 'concrete',
                    blocksMovement: true, blocksBullets: true
                });
            }

            this.spawnPoints.push({
                x: info.centerX + 15.0,
                y: 0.0,
                z: info.centerZ,
                sector: 'civic_plaza_' + info.gx + '_' + info.gz,
                district: DISTRICT_TYPES.CIVIC_PLAZA
            });
        }

        // ====================================================================

        // ====================================================================
        // 10B. 五大戰術地圖共用材質與幾何輔助工具
        // ====================================================================

        _createTacticalRangeMaterials() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const indTex = createIndustrialWallTexture(THREE, this._disposables);
            const corrTex = createCorrugatedMetalPBRTextures(THREE, this._disposables);
            const helipadTex = createHelipadTexture(THREE, this._disposables);

            const makeStd = (opts) => {
                const m = new THREE.MeshStandardMaterial(opts);
                this._disposables.push(m);
                return m;
            };

            return {
                darkWall: makeStd({ color: 0x3b4048, map: indTex, bumpMap: concTex.bumpMap, bumpScale: 0.03, roughness: 0.84, metalness: 0.14 }),
                concrete: makeStd({ color: 0x8f96a0, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.03, roughness: 0.85, metalness: 0.06 }),
                concreteDark: makeStd({ color: 0x4d535c, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.88, metalness: 0.08 }),
                desertWall: makeStd({ color: 0xb9a484, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.9, metalness: 0.03 }),
                epoxyFloor: makeStd({ color: 0x2c3138, roughness: 0.48, metalness: 0.22 }),
                wetAsphalt: makeStd({ color: 0x1e232a, roughness: 0.22, metalness: 0.35 }),
                carpetDark: makeStd({ color: 0x2b303a, roughness: 0.95, metalness: 0.01 }),
                marble: makeStd({ color: 0xd8dce2, roughness: 0.28, metalness: 0.12 }),
                acousticFoam: makeStd({ color: 0x232730, map: foamTex, roughness: 0.94, metalness: 0.03 }),
                matteSteel: makeStd({ color: 0x1d2229, roughness: 0.42, metalness: 0.78 }),
                silverSteel: makeStd({ color: 0x9aa4b0, roughness: 0.32, metalness: 0.84 }),
                grateSteel: makeStd({ color: 0x4a5562, roughness: 0.46, metalness: 0.75, transparent: true, opacity: 0.78 }),
                corrugated: makeStd({ color: 0xffffff, map: corrTex.map, bumpMap: corrTex.bumpMap, bumpScale: 0.05, roughness: 0.56, metalness: 0.45 }),
                plywood: makeStd({ color: 0x9e7b52, roughness: 0.82, metalness: 0.04 }),
                woodCrate: makeStd({ color: 0x7c5c38, roughness: 0.86, metalness: 0.04 }),
                rubberBlack: makeStd({ color: 0x16191d, roughness: 0.9, metalness: 0.06 }),
                ammoGreen: makeStd({ color: 0x3b4f39, roughness: 0.72, metalness: 0.28 }),
                gantryBlue: makeStd({ color: 0x19578c, roughness: 0.45, metalness: 0.65 }),
                sandbag: makeStd({ color: 0x8e7c5b, roughness: 0.94, metalness: 0.02 }),
                tentOlive: makeStd({ color: 0x3e513c, roughness: 0.88, metalness: 0.04 }),
                radarWhite: makeStd({ color: 0xe6ebf0, roughness: 0.42, metalness: 0.12 }),
                glassBulletproof: makeStd({ color: 0x588eb5, roughness: 0.1, metalness: 0.22, transparent: true, opacity: 0.44 }),
                liquidNitrogen: makeStd({ color: 0x3ad8ff, emissive: 0x1496d4, emissiveIntensity: 1.4, roughness: 0.15, transparent: true, opacity: 0.68 }),
                lightColdWhite: makeStd({ color: 0xeaf6ff, emissive: 0xcfeaff, emissiveIntensity: 1.8, roughness: 0.2 }),
                lightWarmAmber: makeStd({ color: 0xffb84d, emissive: 0xff981a, emissiveIntensity: 1.7, roughness: 0.25 }),
                beaconRed: makeStd({ color: 0xff2626, emissive: 0xff1414, emissiveIntensity: 2.0, roughness: 0.25 }),
                beaconGreen: makeStd({ color: 0x26ff6a, emissive: 0x12d84f, emissiveIntensity: 1.7, roughness: 0.25 }),
                targetEnemy: makeStd({ color: 0xb8322a, roughness: 0.78, metalness: 0.1 }),
                targetHostage: makeStd({ color: 0x2c6eb5, roughness: 0.78, metalness: 0.1 }),
                lineWhite: makeStd({ color: 0xe8edf2, roughness: 0.7, metalness: 0.05 }),
                helipadPad: makeStd({ color: 0xffffff, map: helipadTex, roughness: 0.78, metalness: 0.08 })
            };
        }

        _initGridRegistry(gridX, gridZ, cellSize, defaultDistrict) {
            const total = gridX * gridZ;
            this._activeGridMeta = { gridX: gridX, gridZ: gridZ, cellSize: cellSize };
            this._blockRegistry = new Array(total);
            for (let gz = 0; gz < gridZ; gz++) {
                for (let gx = 0; gx < gridX; gx++) {
                    const minX = gx * cellSize;
                    const minZ = gz * cellSize;
                    this._blockRegistry[gz * gridX + gx] = {
                        gx: gx,
                        gz: gz,
                        minX: minX,
                        maxX: minX + cellSize,
                        minZ: minZ,
                        maxZ: minZ + cellSize,
                        centerX: minX + cellSize * 0.5,
                        centerZ: minZ + cellSize * 0.5,
                        district: defaultDistrict
                    };
                }
            }
        }

        _buildBoxStaircase(idPrefix, x, baseY, z, width, totalHeight, runLength, stepCount, climbDir, matKey, mat, surfaceType) {
            const rise = totalHeight / stepCount;
            const run = runLength / stepCount;
            const alongX = (climbDir === '+x' || climbDir === '-x');
            const sign = (climbDir === '+x' || climbDir === '+z') ? 1 : -1;

            for (let i = 0; i < stepCount; i++) {
                const stepTop = baseY + (i + 1) * rise;
                const offset = -sign * (runLength * 0.5) + sign * ((i + 0.5) * run);
                this._activeBatch.addBox(
                    matKey, mat,
                    alongX ? (x + offset) : x,
                    baseY + (stepTop - baseY) * 0.5,
                    alongX ? z : (z + offset),
                    alongX ? run : width,
                    stepTop - baseY,
                    alongX ? width : run
                );
            }

            const startCoord = alongX ? (x - sign * runLength * 0.5) : (z - sign * runLength * 0.5);
            const endCoord = alongX ? (x + sign * runLength * 0.5) : (z + sign * runLength * 0.5);
            this._registerElement({
                id: idPrefix + '_ramp_collider',
                kind: 'stair_ramp',
                x: x,
                baseY: baseY,
                z: z,
                width: alongX ? runLength : width,
                height: totalHeight,
                depth: alongX ? width : runLength,
                surfaceType: surfaceType || 'steel',
                blocksMovement: true,
                blocksBullets: true,
                skipVisual: true,
                ramp: {
                    axis: alongX ? 'x' : 'z',
                    start: startCoord,
                    end: endCoord,
                    startY: baseY,
                    endY: baseY + totalHeight
                }
            });
        }

        // ====================================================================
        // 10C. 必做核心：【黑色行動戰術評估靶場】（60 × 80，6 × 8 網格）
        // ====================================================================

        _buildBlackOpsTacticalRange() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(6, 8, 10.0, 'firing_range');

            const W = 60.0;
            const D = 80.0;
            const H = 7.2;
            const T = 0.4;

            // 全封閉地坪、天花板與外圍 0.4 單位厚牆體
            batch.addBox('epoxy', M.epoxyFloor, W * 0.5, -0.05, D * 0.5, W, 0.1, D);
            this._registerElement({
                id: 'botr_ceiling', kind: 'ceiling',
                x: W * 0.5, baseY: H, z: D * 0.5, width: W + T * 2, height: 0.4, depth: D + T * 2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_west', kind: 'perimeter_wall',
                x: -T * 0.5, baseY: 0, z: D * 0.5, width: T, height: H, depth: D + T * 2,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_east', kind: 'perimeter_wall',
                x: W + T * 0.5, baseY: 0, z: D * 0.5, width: T, height: H, depth: D + T * 2,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_north_z80', kind: 'perimeter_wall',
                x: W * 0.5, baseY: 0, z: D + T * 0.5, width: W, height: H, depth: T,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            // Z = 0 南牆（[1,0] 處留寬 2.4 × 高 2.4 雙開防爆氣密門洞，中心 X = 15.0）
            this._registerElement({
                id: 'botr_wall_south_left', kind: 'perimeter_wall',
                x: 6.9, baseY: 0, z: -T * 0.5, width: 13.8, height: H, depth: T,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_south_right', kind: 'perimeter_wall',
                x: 38.1, baseY: 0, z: -T * 0.5, width: 43.8, height: H, depth: T,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_blast_door_lintel', kind: 'door_lintel',
                x: 15.0, baseY: 2.4, z: -T * 0.5, width: 2.4, height: H - 2.4, depth: T,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });

            // 一、西側：主射擊長廊區（X: 0~20, Z: 0~80）
            // [0,0] 靠西牆長 8 × 寬 1.2 改槍台 + 武器測試箱 + 電子顯示屏 + 冷白 LED 模組化槍架
            this._registerElement({
                id: 'botr_workbench_0_0', kind: 'gun_workbench',
                x: 0.8, baseY: 0, z: 5.0, width: 1.2, height: 0.95, depth: 8.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            batch.addBox('ammo_green', M.ammoGreen, 0.75, 1.12, 2.6, 0.7, 0.34, 1.1);
            batch.addBox('ammo_green', M.ammoGreen, 0.75, 1.12, 4.4, 0.7, 0.34, 1.1);
            batch.addBox('matte_steel', M.matteSteel, 0.75, 1.32, 6.8, 0.14, 0.55, 0.95);
            batch.addBox('cold_white', M.lightColdWhite, 0.83, 1.32, 6.8, 0.04, 0.46, 0.86);
            batch.addBox('cold_white', M.lightColdWhite, 0.22, 1.9, 5.0, 0.04, 1.2, 6.4);
            batch.addBox('matte_steel', M.matteSteel, 0.27, 1.9, 5.0, 0.08, 1.05, 6.1);

            // [1,0] 雙開防爆氣密門門葉、綠色彈藥補給箱與急救包掛架
            batch.addBox('matte_steel', M.matteSteel, 14.38, 1.2, 0.02, 1.16, 2.36, 0.14);
            batch.addBox('matte_steel', M.matteSteel, 15.62, 1.2, 0.02, 1.16, 2.36, 0.14);
            this._registerElement({
                id: 'botr_ammo_crate_1_0', kind: 'ammo_crate',
                x: 17.4, baseY: 0, z: 1.1, width: 1.4, height: 0.9, depth: 0.9,
                matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel'
            });
            batch.addBox('beacon_red', M.beaconRed, 18.8, 1.45, 0.32, 0.55, 0.65, 0.25);

            // [0,1] & [1,1] 沿 Z = 15 橫向 4 個標準射擊隔間（寬 4.0）
            const laneCentersX = [3.5, 7.5, 11.5, 15.5];
            const dividerXs = [1.5, 5.5, 9.5, 13.5, 17.5];
            for (let i = 0; i < dividerXs.length; i++) {
                this._registerElement({
                    id: 'botr_stall_steel_' + i, kind: 'stall_divider',
                    x: dividerXs[i], baseY: 0, z: 15.0, width: 0.2, height: 1.4, depth: 2.2,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({
                    id: 'botr_stall_glass_' + i, kind: 'stall_glass',
                    x: dividerXs[i], baseY: 1.4, z: 15.0, width: 0.08, height: 1.0, depth: 2.2,
                    matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                    blocksMovement: true, blocksBullets: false
                });
            }
            for (let i = 0; i < laneCentersX.length; i++) {
                const lx = laneCentersX[i];
                this._registerElement({
                    id: 'botr_shooting_desk_' + i, kind: 'shooting_desk',
                    x: lx, baseY: 0, z: 15.4, width: 3.7, height: 1.0, depth: 1.0,
                    matKey: 'rubber', material: M.rubberBlack, surfaceType: 'rubber'
                });
                batch.addBox('matte_steel', M.matteSteel, lx + 1.45, 1.06, 15.35, 0.36, 0.12, 0.42);
                batch.addBox('beacon_green', M.beaconGreen, lx + 1.4, 1.13, 15.26, 0.08, 0.04, 0.08);
                batch.addBox('beacon_red', M.beaconRed, lx + 1.5, 1.13, 15.44, 0.08, 0.04, 0.08);
            }

            // [0,2] ~ [1,6] 50 公尺核心射擊靶道區（Z: 20~70）
            const distMarksZ = [20, 30, 40, 50, 60];
            for (let i = 0; i < distMarksZ.length; i++) {
                batch.addBox('line_white', M.lineWhite, 10.0, 0.012, distMarksZ[i], 19.2, 0.02, 0.24);
            }
            batch.addBox('acoustic', M.acousticFoam, 0.1, 3.6, 45.0, 0.16, 6.4, 50.0);
            batch.addBox('acoustic', M.acousticFoam, 19.7, 3.6, 45.0, 0.16, 6.4, 50.0);
            for (let z = 20.0; z <= 70.0; z += 5.0) {
                batch.addBox('warm_amber', M.lightWarmAmber, 0.2, 3.6, z, 0.08, 5.2, 0.16);
                batch.addBox('warm_amber', M.lightWarmAmber, 19.6, 3.6, z, 0.08, 5.2, 0.16);
            }
            const railTargetsZ = [28.0, 38.0, 48.0, 62.0];
            for (let i = 0; i < laneCentersX.length; i++) {
                const lx = laneCentersX[i];
                batch.addBox('matte_steel', M.matteSteel, lx, H - 0.18, 45.0, 0.22, 0.28, 54.0);
                batch.addBox('silver_steel', M.silverSteel, lx, 4.6, railTargetsZ[i], 0.06, 4.8, 0.06);
                this._registerElement({
                    id: 'botr_rail_target_' + i, kind: 'tactical_target',
                    x: lx, baseY: 1.1, z: railTargetsZ[i], width: 0.65, height: 1.45, depth: 0.08,
                    matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper',
                    blocksMovement: false, blocksBullets: true
                });
            }
            for (let z = 22.0; z <= 68.0; z += 8.0) {
                this._registerElement({
                    id: 'botr_baffle_' + Math.round(z), kind: 'ricochet_baffle',
                    x: 10.0, baseY: H - 1.35, z: z, width: 19.2, height: 1.25, depth: 0.5,
                    rotX: Math.PI / 6,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel',
                    blocksMovement: false, blocksBullets: true
                });
            }
            // [0,3]（25m處）與 [1,5]（45m處）電動翻轉抗彈鋼板人形靶
            this._registerElement({
                id: 'botr_popup_steel_25m', kind: 'armor_steel_target',
                x: 5.5, baseY: 0.0, z: 40.0, width: 0.72, height: 1.55, depth: 0.14,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_popup_steel_45m', kind: 'armor_steel_target',
                x: 13.5, baseY: 0.0, z: 60.0, width: 0.72, height: 1.55, depth: 0.14,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });

            // [0,7] & [1,7] 貼 Z = 80 向下傾斜 45 度吸彈斜坡（高 4.0）+ 紅色警示燈 + 排煙風機格柵
            this._registerElement({
                id: 'botr_bullet_trap_slope', kind: 'bullet_backstop',
                x: 10.0, baseY: 0.0, z: 78.2, width: 19.6, height: 4.0, depth: 2.8,
                rotX: Math.PI * 0.25,
                matKey: 'rubber', material: M.rubberBlack, surfaceType: 'steel'
            });
            batch.addBox('beacon_red', M.beaconRed, 10.0, 5.2, 79.4, 0.45, 0.45, 0.45);
            batch.addBox('silver_steel', M.silverSteel, 17.5, 5.5, 79.6, 3.2, 2.2, 0.3);

            // 二、中央通道與觀察走廊區（X: 20~30, Z: 0~80）
            this._registerElement({
                id: 'botr_corridor_west_wall', kind: 'soundproof_wall',
                x: 20.0, baseY: 0, z: 40.0, width: T, height: H, depth: D,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });

            // [2,0] & [2,1] 戰術簡報與控制室
            this._registerElement({
                id: 'botr_ctrl_south_sill', kind: 'control_wall',
                x: 25.0, baseY: 0, z: 20.0, width: 10.0, height: 1.0, depth: T,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_south_glass', kind: 'control_glass',
                x: 25.0, baseY: 1.0, z: 20.0, width: 7.6, height: 1.8, depth: 0.1,
                matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });
            this._registerElement({
                id: 'botr_ctrl_south_head', kind: 'control_wall',
                x: 25.0, baseY: 2.8, z: 20.0, width: 10.0, height: H - 2.8, depth: T,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_0_a', kind: 'control_wall',
                x: 30.0, baseY: 0, z: 2.2, width: T, height: H, depth: 4.4,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_0_lintel', kind: 'door_lintel',
                x: 30.0, baseY: 2.2, z: 5.0, width: T, height: H - 2.2, depth: 1.2,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_0_b', kind: 'control_wall',
                x: 30.0, baseY: 0, z: 7.8, width: T, height: H, depth: 4.4,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_1_sill', kind: 'control_wall',
                x: 30.0, baseY: 0, z: 15.0, width: T, height: 1.0, depth: 10.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_1_glass', kind: 'control_glass',
                x: 30.0, baseY: 1.0, z: 15.0, width: 0.1, height: 1.6, depth: 8.8,
                matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_1_head', kind: 'control_wall',
                x: 30.0, baseY: 2.6, z: 15.0, width: T, height: H - 2.6, depth: 10.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_console_main', kind: 'console_desk',
                x: 25.0, baseY: 0, z: 16.5, width: 5.2, height: 0.95, depth: 1.1,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_sandtable', kind: 'tactical_sandtable',
                x: 25.0, baseY: 0, z: 8.0, width: 2.8, height: 0.9, depth: 2.0,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'steel'
            });
            batch.addBox('cold_white', M.lightColdWhite, 25.0, 0.93, 8.0, 2.4, 0.05, 1.6);

            // [2,2] ~ [2,5] 防彈玻璃中央觀察長廊（Z: 20~60）
            this._registerElement({
                id: 'botr_obs_east_sill', kind: 'obs_wall',
                x: 30.0, baseY: 0, z: 40.0, width: T, height: 1.0, depth: 40.0,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_obs_east_glass', kind: 'obs_glass',
                x: 30.0, baseY: 1.0, z: 40.0, width: 0.14, height: 1.6, depth: 39.2,
                matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });
            this._registerElement({
                id: 'botr_obs_east_head', kind: 'obs_wall',
                x: 30.0, baseY: 2.6, z: 40.0, width: T, height: H - 2.6, depth: 40.0,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            for (let z = 25.0; z <= 55.0; z += 10.0) {
                this._registerElement({
                    id: 'botr_bench_' + Math.round(z), kind: 'metal_bench',
                    x: 21.2, baseY: 0, z: z, width: 0.7, height: 0.48, depth: 2.4,
                    matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel'
                });
                batch.addBox('beacon_red', M.beaconRed, 20.32, 1.25, z + 2.4, 0.24, 0.75, 0.55);
            }

            // [2,6] & [2,7] CQB 模擬屋準備閘門區（Z: 60~80）
            this._registerElement({
                id: 'botr_gate_wall_a', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 62.2, width: T, height: H, depth: 4.4,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_gate_wall_lintel', kind: 'door_lintel',
                x: 30.0, baseY: 2.2, z: 65.0, width: T, height: H - 2.2, depth: 1.2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_gate_wall_b', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 67.8, width: T, height: H, depth: 4.4,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            batch.addBox('beacon_red', M.beaconRed, 29.72, 2.55, 65.0, 0.14, 0.22, 0.45);
            batch.addBox('beacon_green', M.beaconGreen, 29.72, 2.55, 65.5, 0.14, 0.22, 0.22);
            this._registerElement({
                id: 'botr_flashbang_box', kind: 'supply_crate',
                x: 29.1, baseY: 0, z: 63.2, width: 0.9, height: 0.85, depth: 1.1,
                matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_turn_wall_s', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 71.6, width: T, height: H, depth: 3.2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_turn_wall_n', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 78.4, width: T, height: H, depth: 3.2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            batch.addCylinder('silver_steel', M.silverSteel, 21.0, 2.5, 79.0, 0.45, 0.45, 0.12, 16, Math.PI * 0.35, 0, Math.PI * 0.25);

            // 三、東側：CQB 室內近戰模擬屋（Killhouse，X: 30~60, Z: 0~50，高 3.0m 不封頂）
            const cqbH = 3.0;
            const addCqbWall = (id, x, z, w, d) => {
                this._registerElement({
                    id: 'botr_cqb_' + id, kind: 'cqb_wall',
                    x: x, baseY: 0, z: z, width: w, height: cqbH, depth: d,
                    matKey: 'plywood', material: M.plywood, surfaceType: 'wood'
                });
            };
            for (let x = 35.0; x <= 55.0; x += 10.0) {
                batch.addBox('matte_steel', M.matteSteel, x, 6.6, 25.0, 0.3, 0.3, 50.0);
                batch.addBox('cold_white', M.lightColdWhite, x, 6.35, 25.0, 0.45, 0.12, 46.0);
            }

            // [3,4], [4,4], [5,4] 入口玄關與 L 型走廊
            addCqbWall('foyer_s1', 33.0, 42.0, 6.0, T);
            addCqbWall('foyer_n1', 33.0, 48.0, 6.0, T);
            this._registerElement({
                id: 'botr_cqb_foyer_crate', kind: 'wood_cover',
                x: 34.4, baseY: 0, z: 45.0, width: 1.4, height: 1.2, depth: 1.4,
                matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood'
            });
            this._registerElement({
                id: 'botr_cqb_corner_target', kind: 'tactical_target',
                x: 35.6, baseY: 0, z: 47.2, width: 0.65, height: 1.5, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });
            addCqbWall('hall_n_sill', 46.0, 48.0, 20.0, 1.0);
            addCqbWall('hall_n_head', 46.0, 48.0, 20.0, 0.8);
            addCqbWall('hall_n_p1', 38.0, 48.0, 4.0, T);
            addCqbWall('hall_n_p2', 46.0, 48.0, 4.0, T);
            addCqbWall('hall_n_p3', 53.0, 48.0, 2.0, T);
            this._registerElement({
                id: 'botr_cqb_tires', kind: 'tire_stack',
                x: 57.6, baseY: 0, z: 46.8, width: 1.8, height: 1.25, depth: 1.8,
                matKey: 'rubber', material: M.rubberBlack, surfaceType: 'rubber'
            });

            // [3,2], [4,2], [3,3], [4,3] 中央客廳與雙門交火室
            addCqbWall('living_s_w', 35.0, 40.0, 10.0, T);
            addCqbWall('living_s_e', 44.0, 40.0, 6.0, T);
            addCqbWall('living_e_wall', 50.0, 30.0, T, 20.0);
            this._registerElement({
                id: 'botr_cqb_sofa', kind: 'sofa_cover',
                x: 34.0, baseY: 0, z: 34.0, width: 2.6, height: 0.85, depth: 1.1,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'wood'
            });
            this._registerElement({
                id: 'botr_cqb_coffee_table', kind: 'table_cover',
                x: 34.0, baseY: 0, z: 31.8, width: 1.8, height: 0.55, depth: 0.9,
                matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood'
            });
            this._registerElement({
                id: 'botr_cqb_hostage_target', kind: 'hostage_target',
                x: 36.2, baseY: 0, z: 36.4, width: 0.65, height: 1.55, depth: 0.1,
                matKey: 'target_hostage', material: M.targetHostage, surfaceType: 'paper'
            });
            this._registerElement({
                id: 'botr_cqb_masked_enemy', kind: 'tactical_target',
                x: 37.0, baseY: 0, z: 36.6, width: 0.65, height: 1.55, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });
            addCqbWall('double_door_w', 35.0, 30.0, 10.0, T);
            addCqbWall('double_door_c', 45.0, 30.0, 4.0, T);
            this._registerElement({
                id: 'botr_cqb_bookshelf', kind: 'bookshelf_cover',
                x: 45.0, baseY: 0, z: 28.4, width: 2.2, height: 1.8, depth: 0.6,
                matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood'
            });

            // [5,2] & [5,3] 東側狙擊長廊與高 1.8（6 階台階）鋼結構二層觀察平台（X: 53~59, Z: 28~36，精準覆蓋 09 出生點 (54, 1.8, 32)）
            this._registerElement({
                id: 'botr_cqb_platform_deck', kind: 'steel_platform',
                x: 56.0, baseY: 1.65, z: 32.0, width: 6.0, height: 0.15, depth: 8.0,
                matKey: 'grate_steel', material: M.grateSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_cqb_platform_rail', kind: 'steel_rail',
                x: 53.1, baseY: 1.8, z: 32.0, width: 0.12, height: 1.1, depth: 8.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel',
                blocksMovement: true, blocksBullets: false
            });
            this._buildBoxStaircase('botr_cqb_plat_stair', 56.0, 0.0, 37.5, 2.2, 1.8, 3.0, 6, '-z', 'matte_steel', M.matteSteel, 'steel');

            // [3,0]~[5,1] 北側終點清剿區與撤離走廊
            addCqbWall('north_zone_s', 42.0, 20.0, 24.0, T);
            for (let i = 0; i < 4; i++) {
                const dx = 33.5 + i * 4.2;
                this._registerElement({
                    id: 'botr_office_desk_' + i, kind: 'office_cubicle',
                    x: dx, baseY: 0, z: 14.5, width: 2.4, height: 1.3, depth: 1.6,
                    matKey: 'plywood', material: M.plywood, surfaceType: 'wood'
                });
            }
            addCqbWall('obj_room_w', 50.0, 14.0, T, 8.0);
            this._registerElement({
                id: 'botr_objective_intel_box', kind: 'objective_bomb',
                x: 55.0, baseY: 0, z: 15.0, width: 1.1, height: 0.85, depth: 0.8,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            batch.addBox('beacon_red', M.beaconRed, 55.0, 0.92, 15.0, 0.35, 0.12, 0.25);
            addCqbWall('extract_corridor_wall', 47.0, 6.0, 26.0, T);

            // 四、東南側：身法與障礙極限測試場（X: 30~60, Z: 50~80）
            const beamHeights = [1.3, 1.0, 0.6];
            const laneBaseXs = [35.0, 45.0, 55.0];
            for (let i = 0; i < 3; i++) {
                const bx = laneBaseXs[i];
                const bh = beamHeights[i];
                this._registerElement({
                    id: 'botr_agility_post_l_' + i, kind: 'agility_post',
                    x: bx - 1.65, baseY: 0, z: 55.0, width: 0.3, height: 2.6, depth: 0.6,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({
                    id: 'botr_agility_post_r_' + i, kind: 'agility_post',
                    x: bx + 1.65, baseY: 0, z: 55.0, width: 0.3, height: 2.6, depth: 0.6,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({
                    id: 'botr_agility_beam_' + i, kind: 'slide_beam',
                    x: bx, baseY: bh, z: 55.0, width: 3.0, height: 0.35, depth: 0.5,
                    matKey: 'warm_amber', material: M.lightWarmAmber, surfaceType: 'steel'
                });
            }

            const climbHeights = [1.1, 1.8, 2.4];
            for (let i = 0; i < 3; i++) {
                const cx = laneBaseXs[i];
                this._registerElement({
                    id: 'botr_vault_wall_' + i, kind: 'vault_wall',
                    x: cx, baseY: 0, z: 65.0, width: 4.2, height: climbHeights[i], depth: 0.45,
                    matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
                });
            }
            this._registerElement({
                id: 'botr_hang_pistol_target', kind: 'tactical_target',
                x: 55.0, baseY: 1.5, z: 68.5, width: 0.6, height: 1.2, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });

            // [3,7] ~ [5,7] 階梯與斜坡步態測試台（寬 12 × 高 3.6 雙向測試台）
            this._registerElement({
                id: 'botr_gait_platform_top', kind: 'gait_platform',
                x: 46.0, baseY: 0.0, z: 75.0, width: 6.0, height: 3.6, depth: 8.0,
                matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
            });
            const rampSpanX = 3.6 / Math.tan((25.0 * Math.PI) / 180.0);
            this._registerElement({
                id: 'botr_gait_ramp_west', kind: 'gait_ramp',
                x: 43.0 - rampSpanX * 0.5, baseY: 0.0, z: 75.0,
                width: rampSpanX, height: 3.6, depth: 6.0,
                surfaceType: 'rubber',
                skipVisual: true,
                ramp: { axis: 'x', start: 43.0 - rampSpanX, end: 43.0, startY: 0.0, endY: 3.6 }
            });
            const rampHyp = Math.hypot(rampSpanX, 3.6);
            const rampGeo = new THREE.BoxGeometry(rampHyp, 0.24, 6.0);
            this._disposables.push(rampGeo);
            const rampMesh = new THREE.Mesh(rampGeo, M.rubberBlack);
            rampMesh.position.set(43.0 - rampSpanX * 0.5, 1.8, 75.0);
            rampMesh.rotation.z = Math.atan2(3.6, rampSpanX);
            rampMesh.castShadow = true;
            rampMesh.receiveShadow = true;
            this.rootGroup.add(rampMesh);

            this._buildBoxStaircase('botr_gait_scissor_east', 51.7, 0.0, 75.0, 6.0, 3.6, 5.4, 18, '-x', 'concrete_dark', M.concreteDark, 'concrete');
            this._registerElement({
                id: 'botr_gait_top_target', kind: 'tactical_target',
                x: 46.0, baseY: 3.6, z: 78.4, width: 0.7, height: 1.5, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });

            this.spawnPoints = [
                { x: 35.0, y: 0.0, z: 45.0, sector: 'range_cqb_killhouse' },
                { x: 52.0, y: 0.0, z: 45.0, sector: 'range_cqb_killhouse' },
                { x: 36.0, y: 0.0, z: 34.0, sector: 'range_cqb_killhouse' },
                { x: 46.0, y: 0.0, z: 24.0, sector: 'range_cqb_killhouse' },
                { x: 54.0, y: 1.8, z: 32.0, sector: 'range_cqb_killhouse' },
                { x: 36.0, y: 0.0, z: 14.0, sector: 'range_cqb_killhouse' },
                { x: 54.0, y: 0.0, z: 14.0, sector: 'range_cqb_killhouse' },
                { x: 45.0, y: 0.0, z: 55.0, sector: 'range_agility_course' },
                { x: 45.0, y: 0.0, z: 65.0, sector: 'range_agility_course' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10D. 地圖一：【極地數據中心：零度伺服器機房】（100 × 100，10 × 10 網格）
        // ====================================================================

        _buildZeroDegreeServerVault() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(10, 10, 10.0, 'zero_degree_server_vault');

            const W = 100.0;
            const D = 100.0;
            const H = 7.2;
            const MEZZ_Y = 3.6;

            batch.addBox('epoxy', M.epoxyFloor, 50.0, -0.05, 50.0, W, 0.1, D);
            this._registerElement({ id: 'zdsv_ceil', kind: 'ceiling', x: 50.0, baseY: H, z: 50.0, width: W, height: 0.4, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'zdsv_wall_w', kind: 'wall', x: -0.2, baseY: 0, z: 50.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'zdsv_wall_e', kind: 'wall', x: 100.2, baseY: 0, z: 50.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'zdsv_wall_s', kind: 'wall', x: 50.0, baseY: 0, z: -0.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'zdsv_wall_n', kind: 'wall', x: 50.0, baseY: 0, z: 100.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });

            // 1. 中央核心反應冷卻井（Grid [4,4], [5,4], [4,5], [5,5]）
            batch.addCylinder('liquid_n2', M.liquidNitrogen, 50.0, 3.6, 50.0, 6.0, 6.0, H, 8);
            this._registerElement({
                id: 'zdsv_core_cryo_col', kind: 'cryo_core',
                x: 50.0, baseY: 0, z: 50.0, width: 11.2, height: H, depth: 11.2,
                matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'glass', skipVisual: true
            });
            const railDirs = [[50, 42.4, 9.0, 0.2], [50, 57.6, 9.0, 0.2], [42.4, 50, 0.2, 9.0], [57.6, 50, 0.2, 9.0]];
            for (let i = 0; i < railDirs.length; i++) {
                this._registerElement({
                    id: 'zdsv_core_rail_' + i, kind: 'guard_rail',
                    x: railDirs[i][0], baseY: 0, z: railDirs[i][1], width: railDirs[i][2], height: 1.1, depth: railDirs[i][3],
                    matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: false
                });
            }
            const corePillars = [[41.5, 41.5], [58.5, 41.5], [41.5, 58.5], [58.5, 58.5]];
            for (let i = 0; i < 4; i++) {
                batch.addCylinder('concrete_dark', M.concreteDark, corePillars[i][0], 3.6, corePillars[i][1], 0.6, 0.6, H, 12);
                this._registerElement({
                    id: 'zdsv_core_pillar_' + i, kind: 'pillar',
                    x: corePillars[i][0], baseY: 0, z: corePillars[i][1], width: 1.2, height: H, depth: 1.2,
                    matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete', skipVisual: true
                });
            }

            // 2. 西側與東側主伺服器陣列區（Grid [1~3, 2~7] & [6~8, 2~7]）
            const serverCols = [1, 2, 3, 6, 7, 8];
            for (let ci = 0; ci < serverCols.length; ci++) {
                const gx = serverCols[ci];
                for (let gz = 2; gz <= 7; gz++) {
                    const cx = gx * 10.0 + 5.0;
                    const cz = gz * 10.0 + 5.0;
                    const isDoghole = (gx === 2 && gz === 3) || (gx === 7 && gz === 6) || (gx === 3 && gz === 6) || (gx === 6 && gz === 3);
                    const rackDepth = isDoghole ? 4.0 : 8.0;
                    const rackZ = isDoghole ? (cz - 2.0) : cz;

                    this._registerElement({
                        id: 'zdsv_rack_w_' + gx + '_' + gz, kind: 'server_rack',
                        x: cx - 2.5, baseY: 0, z: rackZ, width: 1.2, height: 2.8, depth: rackDepth,
                        matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                    });
                    this._registerElement({
                        id: 'zdsv_rack_e_' + gx + '_' + gz, kind: 'server_rack',
                        x: cx + 2.5, baseY: 0, z: rackZ, width: 1.2, height: 2.8, depth: rackDepth,
                        matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                    });
                    if (isDoghole) {
                        this._registerElement({
                            id: 'zdsv_cart_' + gx + '_' + gz, kind: 'maint_cart',
                            x: cx, baseY: 0, z: cz + 2.4, width: 1.4, height: 1.05, depth: 1.0,
                            matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel'
                        });
                    }
                }
            }

            // 3. 二層高空鋼格柵維修天橋網（Y = 3.6，完全對齊 09 號模組 getSurfaceHeightAt 範圍）
            const catwalkRects = [
                { id: 'cw_west', x: 25.0, z: 50.0, w: 2.4, d: 80.0 },
                { id: 'cw_east', x: 75.0, z: 50.0, w: 2.4, d: 80.0 },
                { id: 'cw_south', x: 50.0, z: 25.0, w: 47.6, d: 2.4 },
                { id: 'cw_north', x: 50.0, z: 75.0, w: 47.6, d: 2.4 }
            ];
            for (let i = 0; i < catwalkRects.length; i++) {
                const cw = catwalkRects[i];
                this._registerElement({
                    id: 'zdsv_' + cw.id, kind: 'catwalk_deck',
                    x: cw.x, baseY: MEZZ_Y - 0.15, z: cw.z, width: cw.w, height: 0.15, depth: cw.d,
                    matKey: 'grate_steel', material: M.grateSteel, surfaceType: 'steel'
                });
            }
            this._buildBoxStaircase('zdsv_stair_sw', 18.0, 0.0, 15.0, 2.2, MEZZ_Y, 6.0, 18, '+x', 'silver_steel', M.silverSteel, 'steel');
            this._buildBoxStaircase('zdsv_stair_se', 82.0, 0.0, 15.0, 2.2, MEZZ_Y, 6.0, 18, '-x', 'silver_steel', M.silverSteel, 'steel');
            this._buildBoxStaircase('zdsv_stair_nw', 18.0, 0.0, 85.0, 2.2, MEZZ_Y, 6.0, 18, '+x', 'silver_steel', M.silverSteel, 'steel');
            this._buildBoxStaircase('zdsv_stair_ne', 82.0, 0.0, 85.0, 2.2, MEZZ_Y, 6.0, 18, '-x', 'silver_steel', M.silverSteel, 'steel');

            // 4. 南北兩端出生點與安檢大廳（Grid [0~9, 0] & [0~9, 9]）
            const lobbyZs = [10.0, 90.0];
            for (let li = 0; li < lobbyZs.length; li++) {
                const lz = lobbyZs[li];
                this._registerElement({ id: 'zdsv_lobby_wall_l_' + li, kind: 'lobby_wall', x: 22.0, baseY: 0, z: lz, width: 32.0, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
                this._registerElement({ id: 'zdsv_lobby_wall_r_' + li, kind: 'lobby_wall', x: 78.0, baseY: 0, z: lz, width: 32.0, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
                for (let ux = 14.0; ux <= 34.0; ux += 10.0) {
                    this._registerElement({ id: 'zdsv_ups_w_' + li + '_' + ux, kind: 'ups_cabinet', x: ux, baseY: 0, z: lz + (li === 0 ? -4.5 : 4.5), width: 3.2, height: 2.2, depth: 1.4, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                    this._registerElement({ id: 'zdsv_ups_e_' + li + '_' + ux, kind: 'ups_cabinet', x: 100.0 - ux, baseY: 0, z: lz + (li === 0 ? -4.5 : 4.5), width: 3.2, height: 2.2, depth: 1.4, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                }
            }

            // 5. 東西最外側管線維修暗廊（Grid [0, 1~8] & [9, 1~8]）
            this._registerElement({ id: 'zdsv_pipe_wall_w', kind: 'corridor_wall', x: 6.0, baseY: 0, z: 50.0, width: 0.4, height: H, depth: 76.0, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'zdsv_pipe_wall_e', kind: 'corridor_wall', x: 94.0, baseY: 0, z: 50.0, width: 0.4, height: H, depth: 76.0, matKey: 'concrete_dark', material: M.concreteDark });
            for (let z = 15.0; z <= 85.0; z += 10.0) {
                this._registerElement({ id: 'zdsv_ibeam_w_' + z, kind: 'cover_pillar', x: 1.2, baseY: 0, z: z, width: 0.8, height: H, depth: 0.8, matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'zdsv_ibeam_e_' + z, kind: 'cover_pillar', x: 98.8, baseY: 0, z: z, width: 0.8, height: H, depth: 0.8, matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel' });
            }

            this.spawnPoints = [
                { x: 50.0, y: 0.0, z: 92.0, sector: 'server_security_lobby' },
                { x: 25.0, y: 0.0, z: 92.0, sector: 'server_security_lobby' },
                { x: 75.0, y: 0.0, z: 92.0, sector: 'server_security_lobby' },
                { x: 5.0,  y: 0.0, z: 50.0, sector: 'server_pipe_corridor' },
                { x: 95.0, y: 0.0, z: 50.0, sector: 'server_pipe_corridor' },
                { x: 36.0, y: 0.0, z: 50.0, sector: 'server_cooling_core' },
                { x: 64.0, y: 0.0, z: 50.0, sector: 'server_cooling_core' },
                { x: 25.0, y: 3.6, z: 50.0, sector: 'server_upper_catwalk' },
                { x: 75.0, y: 3.6, z: 50.0, sector: 'server_upper_catwalk' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10E. 地圖二：【暴雨貨運站：24號高架月台】（120 × 90，12 × 9 網格）
        // ====================================================================

        _buildPier24RainTerminal() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(12, 9, 10.0, 'pier_24_rain_terminal');

            const W = 120.0;
            const D = 90.0;

            batch.addBox('wet_asphalt', M.wetAsphalt, 60.0, -0.05, 45.0, W, 0.1, D);
            this._registerElement({ id: 'p24_wall_w', kind: 'perimeter', x: -0.2, baseY: 0, z: 45.0, width: 0.4, height: 4.5, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'p24_wall_e', kind: 'perimeter', x: 120.2, baseY: 0, z: 45.0, width: 0.4, height: 4.5, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'p24_wall_s', kind: 'perimeter', x: 60.0, baseY: 0, z: -0.2, width: W, height: 6.4, depth: 0.4, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'p24_wall_n', kind: 'perimeter', x: 60.0, baseY: 0, z: 90.2, width: W, height: 4.5, depth: 0.4, matKey: 'concrete_dark', material: M.concreteDark });

            // 1. 中央雙軌貨運火車陣列（Grid [1~10, 3], [1~10, 4], [1~10, 5]）
            for (let c = 0; c < 5; c++) {
                const carX = 20.0 + c * 20.0;
                this._registerElement({
                    id: 'p24_train1_flatbed_' + c, kind: 'train_flatbed',
                    x: carX, baseY: 1.2, z: 35.0, width: 18.0, height: 0.35, depth: 3.2,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({ id: 'p24_train1_bogie_l_' + c, kind: 'train_bogie', x: carX - 7.4, baseY: 0, z: 35.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_train1_bogie_r_' + c, kind: 'train_bogie', x: carX + 7.4, baseY: 0, z: 35.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                const isRed = (c % 2 === 0);
                this._registerElement({
                    id: 'p24_train1_container_' + c, kind: 'train_container',
                    x: carX, baseY: 1.55, z: 35.0, width: 14.0, height: 2.6, depth: 2.6,
                    matKey: isRed ? 'target_enemy' : 'gantry_blue',
                    material: isRed ? M.targetEnemy : M.gantryBlue,
                    surfaceType: 'steel'
                });
            }
            for (let x = 18.0; x <= 102.0; x += 14.0) {
                this._registerElement({
                    id: 'p24_track_bollard_' + x, kind: 'track_cover',
                    x: x, baseY: 0, z: 45.0 + ((x % 28 === 0) ? 1.8 : -1.8), width: 2.4, height: 1.15, depth: 1.0,
                    matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
                });
            }
            for (let c = 0; c < 5; c++) {
                const carX = 20.0 + c * 20.0;
                this._registerElement({
                    id: 'p24_train2_flatbed_' + c, kind: 'train_flatbed',
                    x: carX, baseY: 1.2, z: 55.0, width: 18.0, height: 0.35, depth: 3.2,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({ id: 'p24_train2_bogie_l_' + c, kind: 'train_bogie', x: carX - 7.4, baseY: 0, z: 55.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_train2_bogie_r_' + c, kind: 'train_bogie', x: carX + 7.4, baseY: 0, z: 55.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });

                const isEmptyFlatbed = (c === 1 || c === 3);
                if (isEmptyFlatbed) {
                    this._buildBoxStaircase('p24_train_ladder_' + c, carX, 0.0, 57.5, 1.4, 1.55, 2.0, 5, '-z', 'silver_steel', M.silverSteel, 'steel');
                } else {
                    this._registerElement({
                        id: 'p24_train2_container_' + c, kind: 'train_container',
                        x: carX, baseY: 1.55, z: 55.0, width: 14.0, height: 2.6, depth: 2.6,
                        matKey: (c % 2 === 0) ? 'gantry_blue' : 'target_enemy',
                        material: (c % 2 === 0) ? M.gantryBlue : M.targetEnemy,
                        surfaceType: 'steel'
                    });
                }
            }

            // 2. 北側 1 號有蓋裝卸月台與海關倉庫（對齊 09 號模組 X: 10~110, Z: 0~30 的 Y=1.2 高架基底）
            this._registerElement({
                id: 'p24_north_platform', kind: 'loading_platform',
                x: 60.0, baseY: 0, z: 15.0, width: 100.0, height: 1.2, depth: 30.0,
                matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
            });
            this._buildBoxStaircase('p24_plat_ramp_w', 8.0, 0.0, 25.0, 4.0, 1.2, 4.0, 6, '+x', 'concrete_dark', M.concreteDark, 'concrete');
            this._buildBoxStaircase('p24_plat_ramp_e', 112.0, 0.0, 25.0, 4.0, 1.2, 4.0, 6, '-x', 'concrete_dark', M.concreteDark, 'concrete');
            batch.addBox('corrugated', M.corrugated, 60.0, 7.2, 25.0, 102.0, 0.25, 11.0);
            for (let x = 15.0; x <= 105.0; x += 10.0) {
                this._registerElement({ id: 'p24_plat_col_' + x, kind: 'steel_column', x: x, baseY: 1.2, z: 28.8, width: 0.45, height: 6.0, depth: 0.45, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                if (x % 20 === 15) {
                    this._registerElement({ id: 'p24_cargo_pallet_' + x, kind: 'cargo_cover', x: x + 3.5, baseY: 1.2, z: 24.5, width: 2.2, height: 1.3, depth: 2.0, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
                }
            }
            const whXs = [30.0, 90.0];
            for (let wi = 0; wi < whXs.length; wi++) {
                const wx = whXs[wi];
                this._registerElement({ id: 'p24_wh_n_' + wi, kind: 'warehouse_wall', x: wx, baseY: 1.2, z: 1.0, width: 40.0, height: 5.2, depth: 0.4, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_w_' + wi, kind: 'warehouse_wall', x: wx - 20.0, baseY: 1.2, z: 10.5, width: 0.4, height: 5.2, depth: 19.0, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_e_' + wi, kind: 'warehouse_wall', x: wx + 20.0, baseY: 1.2, z: 10.5, width: 0.4, height: 5.2, depth: 19.0, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_sl_' + wi, kind: 'warehouse_wall', x: wx - 12.0, baseY: 1.2, z: 20.0, width: 16.0, height: 5.2, depth: 0.4, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_sr_' + wi, kind: 'warehouse_wall', x: wx + 12.0, baseY: 1.2, z: 20.0, width: 16.0, height: 5.2, depth: 0.4, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                batch.addBox('corrugated', M.corrugated, wx, 6.5, 10.5, 40.4, 0.25, 19.4);
            }

            // 3. 南側 2 號露天貨櫃堆場與高 14 巨型藍色龍門吊區（Grid [0~11, 6~8]）
            const truckXs = [26.0, 60.0, 94.0];
            for (let ti = 0; ti < truckXs.length; ti++) {
                this._registerElement({ id: 'p24_truck_cab_' + ti, kind: 'semi_truck', x: truckXs[ti] - 7.5, baseY: 0, z: 65.0, width: 3.4, height: 2.9, depth: 2.6, matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_truck_box_' + ti, kind: 'semi_trailer', x: truckXs[ti] + 1.5, baseY: 1.1, z: 65.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
            }
            for (let gx = 1; gx <= 10; gx += 2) {
                const cx = gx * 10.0 + 8.0;
                this._registerElement({ id: 'p24_yard_c1_' + gx, kind: 'yard_container', x: cx, baseY: 0, z: 75.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_yard_c2_' + gx, kind: 'yard_container', x: cx + 2.0, baseY: 0, z: 83.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
                if (gx % 4 === 1) {
                    this._registerElement({ id: 'p24_yard_top_' + gx, kind: 'yard_container', x: cx, baseY: 2.6, z: 75.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });
                }
            }
            const craneLegs = [[52.0, 62.0], [68.0, 62.0], [52.0, 88.0], [68.0, 88.0]];
            for (let i = 0; i < 4; i++) {
                this._registerElement({ id: 'p24_crane_leg_' + i, kind: 'gantry_leg', x: craneLegs[i][0], baseY: 0, z: craneLegs[i][1], width: 1.1, height: 14.0, depth: 1.1, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
            }
            this._registerElement({ id: 'p24_crane_bridge', kind: 'gantry_bridge', x: 60.0, baseY: 13.2, z: 75.0, width: 18.0, height: 0.8, depth: 28.0, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
            this._buildBoxStaircase('p24_crane_access', 50.8, 0.0, 75.0, 1.2, 14.0, 12.0, 35, '+z', 'silver_steel', M.silverSteel, 'steel');

            // 4. 東西兩端碼頭轉運廣場（Grid [0, 0~8] & [11, 0~8]）
            for (let z = 15.0; z <= 75.0; z += 15.0) {
                this._registerElement({ id: 'p24_jersey_w_' + z, kind: 'jersey_barrier', x: 5.0, baseY: 0, z: z, width: 1.2, height: 1.1, depth: 4.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
                this._registerElement({ id: 'p24_jersey_e_' + z, kind: 'jersey_barrier', x: 115.0, baseY: 0, z: z, width: 1.2, height: 1.1, depth: 4.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            }

            this.spawnPoints = [
                { x: 114.0, y: 0.0, z: 45.0, sector: 'pier_terminal_plaza' },
                { x: 114.0, y: 0.0, z: 20.0, sector: 'pier_terminal_plaza' },
                { x: 114.0, y: 0.0, z: 72.0, sector: 'pier_terminal_plaza' },
                { x: 60.0,  y: 0.0, z: 45.0, sector: 'pier_dual_rail_yard' },
                { x: 35.0,  y: 1.2, z: 22.0, sector: 'pier_north_platform_warehouse' },
                { x: 85.0,  y: 1.2, z: 22.0, sector: 'pier_north_platform_warehouse' },
                { x: 40.0,  y: 0.0, z: 75.0, sector: 'pier_south_container_gantry' },
                { x: 80.0,  y: 0.0, z: 75.0, sector: 'pier_south_container_gantry' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10F. 地圖三：【廢棄電視台演播廳：午夜頻道】（110 × 110，11 × 11 網格）
        // ====================================================================

        _buildMidnightBroadcastStudio() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(11, 11, 10.0, 'midnight_broadcast_studio');

            const W = 110.0;
            const D = 110.0;
            const H = 7.2;

            batch.addBox('carpet', M.carpetDark, 55.0, -0.05, 55.0, W, 0.1, D);
            this._registerElement({ id: 'mbs_ceil', kind: 'ceiling', x: 55.0, baseY: H, z: 55.0, width: W, height: 0.4, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'mbs_wall_w', kind: 'wall', x: -0.2, baseY: 0, z: 55.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'mbs_wall_e', kind: 'wall', x: 110.2, baseY: 0, z: 55.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'mbs_wall_s', kind: 'wall', x: 55.0, baseY: 0, z: -0.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'mbs_wall_n', kind: 'wall', x: 55.0, baseY: 0, z: 110.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });

            // 1. 中央 1 號主新聞演播廳（Grid [4~6, 4~6]）
            const studioWalls = [
                { id: 'sw_w1', x: 40.0, z: 45.0, w: 0.4, d: 8.0 },
                { id: 'sw_w2', x: 40.0, z: 65.0, w: 0.4, d: 8.0 },
                { id: 'sw_e1', x: 70.0, z: 45.0, w: 0.4, d: 8.0 },
                { id: 'sw_e2', x: 70.0, z: 65.0, w: 0.4, d: 8.0 },
                { id: 'sw_s1', x: 46.0, z: 40.0, w: 10.0, d: 0.4 },
                { id: 'sw_s2', x: 64.0, z: 40.0, w: 10.0, d: 0.4 },
                { id: 'sw_n1', x: 46.0, z: 70.0, w: 10.0, d: 0.4 },
                { id: 'sw_n2', x: 64.0, z: 70.0, w: 10.0, d: 0.4 }
            ];
            for (let i = 0; i < studioWalls.length; i++) {
                const sw = studioWalls[i];
                this._registerElement({ id: 'mbs_' + sw.id, kind: 'studio_wall', x: sw.x, baseY: 0, z: sw.z, width: sw.w, height: H, depth: sw.d, matKey: 'acoustic', material: M.acousticFoam, surfaceType: 'concrete' });
            }
            this._registerElement({ id: 'mbs_anchor_desk', kind: 'anchor_desk', x: 55.0, baseY: 0, z: 58.2, width: 6.4, height: 1.1, depth: 2.0, matKey: 'marble', material: M.marble, surfaceType: 'concrete' });
            this._registerElement({ id: 'mbs_news_backdrop', kind: 'backdrop', x: 55.0, baseY: 0, z: 62.2, width: 10.0, height: 3.4, depth: 0.4, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'wood' });
            const camSpots = [[45, 45], [65, 45], [45, 65], [65, 65]];
            for (let i = 0; i < 4; i++) {
                this._registerElement({ id: 'mbs_cam_crane_' + i, kind: 'camera_rig', x: camSpots[i][0], baseY: 0, z: camSpots[i][1], width: 1.6, height: 1.8, depth: 1.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
            }
            // [5,3] 離地 3.6 懸掛全玻璃窗「總導播控制室」（精準對齊 09 號模組 X: 49~61, Z: 31~39）
            this._registerElement({ id: 'mbs_director_floor', kind: 'director_room', x: 55.0, baseY: 3.3, z: 35.0, width: 12.0, height: 0.3, depth: 8.0, matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete' });
            this._registerElement({ id: 'mbs_director_glass', kind: 'director_glass', x: 55.0, baseY: 4.5, z: 39.0, width: 11.6, height: 1.6, depth: 0.14, matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass', blocksMovement: true, blocksBullets: false });

            // 2. 外圍四向環形公關走廊
            const pillarCoords = [[34, 34], [55, 34], [76, 34], [34, 55], [76, 55], [34, 76], [55, 76], [76, 76]];
            for (let i = 0; i < pillarCoords.length; i++) {
                this._registerElement({ id: 'mbs_marble_col_' + i, kind: 'marble_column', x: pillarCoords[i][0], baseY: 0, z: pillarCoords[i][1], width: 1.2, height: H, depth: 1.2, matKey: 'marble', material: M.marble, surfaceType: 'concrete' });
            }

            // 3. 西北與東北新聞編輯室區（12 組十字工作隔斷）
            const deskCenters = [
                [8, 10], [20, 10], [8, 22], [20, 22], [8, 34], [20, 34],
                [90, 10], [102, 10], [90, 22], [102, 22], [90, 34], [102, 34]
            ];
            for (let i = 0; i < deskCenters.length; i++) {
                const dx = deskCenters[i][0];
                const dz = deskCenters[i][1];
                this._registerElement({ id: 'mbs_cubicle_x_' + i, kind: 'cubicle', x: dx, baseY: 0, z: dz, width: 4.4, height: 1.3, depth: 0.3, matKey: 'plywood', material: M.plywood, surfaceType: 'wood' });
                this._registerElement({ id: 'mbs_cubicle_z_' + i, kind: 'cubicle', x: dx, baseY: 0, z: dz, width: 0.3, height: 1.3, depth: 4.4, matKey: 'plywood', material: M.plywood, surfaceType: 'wood' });
            }

            // 4. 西南化裝間與道具倉庫（Grid [0~2, 6~10]）
            this._registerElement({ id: 'mbs_makeup_div', kind: 'interior_wall', x: 15.0, baseY: 0, z: 80.0, width: 28.0, height: 3.6, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
            for (let z = 88.0; z <= 104.0; z += 8.0) {
                this._registerElement({ id: 'mbs_prop_crate_' + z, kind: 'prop_crate', x: 9.0, baseY: 0, z: z, width: 3.6, height: 1.6, depth: 2.2, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
            }

            // 5. 東南大樓電梯大廳與安保室（Grid [8~10, 6~10]）
            this._registerElement({ id: 'mbs_reception_desk', kind: 'reception', x: 92.0, baseY: 0, z: 75.0, width: 6.0, height: 1.1, depth: 1.4, matKey: 'marble', material: M.marble, surfaceType: 'concrete' });
            for (let i = 0; i < 4; i++) {
                batch.addBox('silver_steel', M.silverSteel, 109.6, 1.3, 72.0 + i * 4.5, 0.2, 2.6, 2.2);
            }

            // 6. 南北中央出入口大廳（Grid [3~7, 0~2] & [3~7, 8~10]）+ [3,2] & [7,2] 雙向樓梯
            this._registerElement({ id: 'mbs_conf_table_s', kind: 'conf_table', x: 55.0, baseY: 0, z: 18.0, width: 6.8, height: 0.85, depth: 2.0, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
            this._registerElement({ id: 'mbs_conf_table_n', kind: 'conf_table', x: 55.0, baseY: 0, z: 92.0, width: 6.8, height: 0.85, depth: 2.0, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
            this._buildBoxStaircase('mbs_stair_w', 35.0, 0.0, 26.0, 2.4, 3.6, 6.0, 18, '+z', 'concrete', M.concrete, 'concrete');
            this._buildBoxStaircase('mbs_stair_e', 75.0, 0.0, 26.0, 2.4, 3.6, 6.0, 18, '+z', 'concrete', M.concrete, 'concrete');

            this.spawnPoints = [
                { x: 55.0, y: 0.0, z: 98.0, sector: 'studio_entrance_security' },
                { x: 35.0, y: 0.0, z: 95.0, sector: 'studio_entrance_security' },
                { x: 75.0, y: 0.0, z: 95.0, sector: 'studio_entrance_security' },
                { x: 15.0, y: 0.0, z: 25.0, sector: 'studio_newsroom_cubicles' },
                { x: 95.0, y: 0.0, z: 25.0, sector: 'studio_newsroom_cubicles' },
                { x: 15.0, y: 0.0, z: 85.0, sector: 'studio_makeup_prop_storage' },
                { x: 95.0, y: 0.0, z: 85.0, sector: 'studio_makeup_prop_storage' },
                { x: 55.0, y: 0.0, z: 54.0, sector: 'studio_main_news_stage' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10G. 地圖四：【沙漠前線雷達哨站：孤狼陣地】（130 × 130，13 × 13 網格）
        // ====================================================================

        _buildOutpostLoneWolf() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(13, 13, 10.0, 'outpost_lone_wolf');

            const W = 130.0;
            const D = 130.0;

            batch.addBox('desert', M.desertWall, 65.0, -0.05, 65.0, W, 0.1, D);
            this._registerElement({ id: 'olw_perim_w', kind: 'perim_wall', x: -0.2, baseY: 0, z: 65.0, width: 0.4, height: 3.6, depth: D, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_e', kind: 'perim_wall', x: 130.2, baseY: 0, z: 65.0, width: 0.4, height: 3.6, depth: D, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_s1', kind: 'perim_wall', x: 30.0, baseY: 0, z: -0.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_s2', kind: 'perim_wall', x: 100.0, baseY: 0, z: -0.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_n1', kind: 'perim_wall', x: 30.0, baseY: 0, z: 130.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_n2', kind: 'perim_wall', x: 100.0, baseY: 0, z: 130.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });

            // 1. 中央雙層雷達控制主樓（Grid [5~7, 5~7] -> 精準對齊 09 號模組 X: 50~80, Z: 50~80）
            const bldgWalls = [
                { id: 'f1_s1', x: 56.5, z: 50.2, w: 13.0, d: 0.4 },
                { id: 'f1_s2', x: 73.5, z: 50.2, w: 13.0, d: 0.4 },
                { id: 'f1_n1', x: 56.5, z: 79.8, w: 13.0, d: 0.4 },
                { id: 'f1_n2', x: 73.5, z: 79.8, w: 13.0, d: 0.4 },
                { id: 'f1_w1', x: 50.2, z: 56.5, w: 0.4, d: 13.0 },
                { id: 'f1_w2', x: 50.2, z: 73.5, w: 0.4, d: 13.0 },
                { id: 'f1_e1', x: 79.8, z: 56.5, w: 0.4, d: 13.0 },
                { id: 'f1_e2', x: 79.8, z: 73.5, w: 0.4, d: 13.0 }
            ];
            for (let i = 0; i < bldgWalls.length; i++) {
                const bw = bldgWalls[i];
                this._registerElement({ id: 'olw_' + bw.id, kind: 'radar_wall', x: bw.x, baseY: 0, z: bw.z, width: bw.w, height: 3.6, depth: bw.d, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            }
            this._registerElement({ id: 'olw_radio_rack', kind: 'radio_rack', x: 61.0, baseY: 0, z: 65.0, width: 3.2, height: 2.4, depth: 2.0, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
            this._buildBoxStaircase('olw_stair_f1_f2', 54.5, 0.0, 65.0, 2.0, 3.6, 5.4, 18, '+z', 'silver_steel', M.silverSteel, 'steel');

            this._registerElement({ id: 'olw_floor2_slab', kind: 'floor_slab', x: 65.0, baseY: 3.4, z: 65.0, width: 30.0, height: 0.2, depth: 30.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            this._registerElement({ id: 'olw_roof_slab', kind: 'roof_slab', x: 65.0, baseY: 7.0, z: 65.0, width: 30.0, height: 0.2, depth: 30.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            this._buildBoxStaircase('olw_stair_f2_roof', 75.5, 3.6, 65.0, 2.0, 3.6, 5.4, 18, '-z', 'silver_steel', M.silverSteel, 'steel');
            this._registerElement({ id: 'olw_parapet_s', kind: 'parapet', x: 65.0, baseY: 7.2, z: 50.2, width: 30.0, height: 1.2, depth: 0.4, matKey: 'concrete', material: M.concrete });
            this._registerElement({ id: 'olw_parapet_n', kind: 'parapet', x: 65.0, baseY: 7.2, z: 79.8, width: 30.0, height: 1.2, depth: 0.4, matKey: 'concrete', material: M.concrete });
            this._registerElement({ id: 'olw_parapet_w', kind: 'parapet', x: 50.2, baseY: 7.2, z: 65.0, width: 0.4, height: 1.2, depth: 30.0, matKey: 'concrete', material: M.concrete });
            this._registerElement({ id: 'olw_parapet_e', kind: 'parapet', x: 79.8, baseY: 7.2, z: 65.0, width: 0.4, height: 1.2, depth: 30.0, matKey: 'concrete', material: M.concrete });
            batch.addCylinder('concrete_dark', M.concreteDark, 65.0, 8.6, 65.0, 4.2, 4.6, 2.8, 16);
            const radomeGeo = new THREE.SphereGeometry(5.0, 20, 14);
            this._disposables.push(radomeGeo);
            const radomeMesh = new THREE.Mesh(radomeGeo, M.radarWhite);
            radomeMesh.position.set(65.0, 11.0, 65.0);
            radomeMesh.castShadow = true;
            radomeMesh.receiveShadow = true;
            this.rootGroup.add(radomeMesh);
            this._registerElement({ id: 'olw_radome_col', kind: 'radome', x: 65.0, baseY: 7.2, z: 65.0, width: 9.2, height: 8.8, depth: 9.2, matKey: 'radar_white', material: M.radarWhite, surfaceType: 'steel', skipVisual: true });

            // 2. 四向開闊巡邏車道與 T 型防爆牆陣列
            const tWalls = [
                [42, 38, 6.0, 0.5], [65, 36, 6.0, 0.5], [88, 38, 6.0, 0.5],
                [42, 92, 6.0, 0.5], [65, 94, 6.0, 0.5], [88, 92, 6.0, 0.5],
                [38, 56, 0.5, 6.0], [38, 74, 0.5, 6.0], [92, 56, 0.5, 6.0], [92, 74, 0.5, 6.0]
            ];
            for (let i = 0; i < tWalls.length; i++) {
                this._registerElement({ id: 'olw_twall_' + i, kind: 't_wall', x: tWalls[i][0], baseY: 0, z: tWalls[i][1], width: tWalls[i][2], height: 2.4, depth: tWalls[i][3], matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            }
            this._registerElement({ id: 'olw_wrecked_jeep', kind: 'vehicle_cover', x: 46.0, baseY: 0, z: 44.0, width: 4.4, height: 1.75, depth: 2.2, rotY: 0.35, matKey: 'tent_olive', material: M.tentOlive, surfaceType: 'steel' });

            // 3. 西北裝甲車維修車間（Grid [0~2, 0~3]）
            batch.addBox('corrugated', M.corrugated, 15.0, 6.0, 18.0, 22.0, 0.25, 28.0);
            this._registerElement({ id: 'olw_apc_chassis', kind: 'apc_cover', x: 15.0, baseY: 0, z: 16.0, width: 3.4, height: 2.1, depth: 6.8, matKey: 'tent_olive', material: M.tentOlive, surfaceType: 'steel' });

            // 4. 東北野戰軍營與醫療帳篷區（Grid [10~12, 0~3]）
            for (let ti = 0; ti < 3; ti++) {
                const tz = 9.0 + ti * 11.0;
                this._registerElement({ id: 'olw_tent_' + ti, kind: 'military_tent', x: 115.0, baseY: 0, z: tz, width: 12.0, height: 3.2, depth: 8.0, matKey: 'tent_olive', material: M.tentOlive, surfaceType: 'wood', blocksMovement: false, blocksBullets: false });
                this._registerElement({ id: 'olw_tent_sandbag_' + ti, kind: 'sandbag_wall', x: 107.5, baseY: 0, z: tz, width: 0.8, height: 1.05, depth: 7.5, matKey: 'sandbag', material: M.sandbag, surfaceType: 'sand' });
            }

            // 5. 西南彈藥庫與發電機陣地（Grid [0~2, 9~12]）
            this._registerElement({ id: 'olw_gen_1', kind: 'generator', x: 10.0, baseY: 0, z: 104.0, width: 4.2, height: 2.2, depth: 2.4, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });
            this._registerElement({ id: 'olw_gen_2', kind: 'generator', x: 10.0, baseY: 0, z: 114.0, width: 4.2, height: 2.2, depth: 2.4, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });
            this._registerElement({ id: 'olw_ammo_berm', kind: 'blast_berm', x: 22.0, baseY: 0, z: 109.0, width: 0.8, height: 2.6, depth: 16.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });

            // 6. 東南直升機起降坪（Grid [10~12, 9~12]）
            batch.addBox('helipad_pad', M.helipadPad, 114.0, 0.04, 114.0, 24.0, 0.08, 24.0);
            this._registerElement({ id: 'olw_fuel_tanker', kind: 'tanker_truck', x: 101.0, baseY: 0, z: 104.0, width: 2.8, height: 2.6, depth: 7.4, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });

            // 7. 南北檢查站雙層鋼結構瞭望哨塔（[6,0] 與 [6,12]）
            const gateZs = [3.0, 127.0];
            for (let gi = 0; gi < gateZs.length; gi++) {
                const gz = gateZs[gi];
                this._registerElement({ id: 'olw_watchtower_' + gi, kind: 'watchtower', x: 56.0, baseY: 0, z: gz, width: 3.6, height: 4.2, depth: 3.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'olw_checkpoint_sandbag_' + gi, kind: 'sandbag_wall', x: 65.0, baseY: 0, z: gz + (gi === 0 ? 4.0 : -4.0), width: 6.0, height: 1.1, depth: 0.9, matKey: 'sandbag', material: M.sandbag, surfaceType: 'sand' });
            }

            this.spawnPoints = [
                { x: 65.0,  y: 0.0, z: 122.0, sector: 'outpost_perimeter_wall' },
                { x: 35.0,  y: 0.0, z: 118.0, sector: 'outpost_perimeter_wall' },
                { x: 95.0,  y: 0.0, z: 118.0, sector: 'outpost_perimeter_wall' },
                { x: 18.0,  y: 0.0, z: 22.0,  sector: 'outpost_vehicle_workshop' },
                { x: 112.0, y: 0.0, z: 22.0,  sector: 'outpost_medical_barracks' },
                { x: 18.0,  y: 0.0, z: 108.0, sector: 'outpost_ammo_generator' },
                { x: 112.0, y: 0.0, z: 108.0, sector: 'outpost_helipad' },
                { x: 65.0,  y: 3.6, z: 65.0,  sector: 'outpost_central_radar_hq' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // 11. 物理碰撞註冊與資源清理
        // ====================================================================

        _registerColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') return;

            for (let i = 0; i < this.buildings.length; i++) {
                const b = this.buildings[i];
                if (!b.blocksMovement && !b.blocksBullets) continue;
                const aabb = b.aabb;
                this.physics.addBoxCollider({
                    id: b.id,
                    minX: aabb.minX,
                    maxX: aabb.maxX,
                    minY: aabb.minY,
                    maxY: aabb.maxY,
                    minZ: aabb.minZ,
                    maxZ: aabb.maxZ,
                    surfaceType: b.surfaceType || 'concrete',
                    blocksMovement: b.blocksMovement,
                    blocksBullets: b.blocksBullets,
                    isDynamic: false,
                    ramp: b.ramp || null
                });
                this.registeredColliderIds.push(b.id);
            }
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];
            this.buildings = [];
            this.spawnPoints = [];
            this._blockRegistry = [];
            this._activeGridMeta = null;
            this.spatialGrid.clear();

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }
            this.rootGroup = null;

            for (let i = 0; i < this._disposables.length; i++) {
                const res = this._disposables[i];
                if (res && typeof res.dispose === 'function') {
                    res.dispose();
                }
            }
            this._disposables = [];
        }

        dispose() {
            this.clear();
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.scene = null;
            this.initialized = false;
        }
    }

    // ========================================================================
    // 12. 實例化與模組註冊匯出
    // ========================================================================

    const mapBuildingsInstance = new MapBuildings();

    const moduleExport = {
        MapBuildingsClass: MapBuildings,
        ArchitecturalBuildingBuilder: ArchitecturalBuildingBuilder,
        WestHillHeightmap: WestHillHeightmap,
        SpatialColliderGrid: SpatialColliderGrid,
        instance: mapBuildingsInstance,
        ARCHITECT_CONSTRAINTS: ARCHITECT_CONSTRAINTS,
        BATTLEFIELD_BOUNDS: BATTLEFIELD_BOUNDS,
        WEST_TUNNEL_SPEC: WEST_TUNNEL_SPEC,
        DISTRICT_TYPES: DISTRICT_TYPES,
        LANDMARK_SPECS: LANDMARK_SPECS,
        CONTAINER_SPECS: CONTAINER_SPECS,
        RANGE_DIMENSIONS: RANGE_DIMENSIONS,
        SHOOTING_LANES_X: SHOOTING_LANES_X,
        WARZONE_STREET_BUILDINGS: WARZONE_STREET_BUILDINGS,
        resolveBlockDistrict: resolveBlockDistrict,
        TACTICAL_MAP_SPECS: TACTICAL_MAP_SPECS,
        resolveTacticalMapSpec: resolveTacticalMapSpec
    };

    TacticalWarfare.MapBuildings = mapBuildingsInstance;
    TacticalWarfare.MapBuildings.ARCHITECT_CONSTRAINTS = ARCHITECT_CONSTRAINTS;
    TacticalWarfare.MapBuildings.BATTLEFIELD_BOUNDS = BATTLEFIELD_BOUNDS;
    TacticalWarfare.MapBuildings.WEST_TUNNEL_SPEC = WEST_TUNNEL_SPEC;
    TacticalWarfare.MapBuildings.DISTRICT_TYPES = DISTRICT_TYPES;
    TacticalWarfare.MapBuildings.LANDMARK_SPECS = LANDMARK_SPECS;
    TacticalWarfare.MapBuildings.CONTAINER_SPECS = CONTAINER_SPECS;

    TacticalWarfare.MapBuildings.TACTICAL_MAP_SPECS = TACTICAL_MAP_SPECS;
    TacticalWarfare.MapBuildings.resolveTacticalMapSpec = resolveTacticalMapSpec;
    TacticalWarfare.registerModule('10_map_buildings', moduleExport);
})(window);
