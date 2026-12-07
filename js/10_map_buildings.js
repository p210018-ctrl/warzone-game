/**
 * ============================================================================
 * 10_map_buildings.js
 * 2000 × 2000 工程級程式化都市戰場與多地圖建築系統（對齊 09_map_terrain_ground.js）
 * ============================================================================
 * 職責與架構：
 * 1. 完整保留室內靶場（firing_range）與經典殘破街道（warzone_ruined_street_legacy）
 * 2. 2000 × 2000 都市戰場（warzone_industrial_2000，X ∈ [-1000, +1000], Z ∈ [-1000, +1000]）：
 *    - 20 × 20 網格共 400 個 100 × 100 區塊，與 09 號模組座標、高度圖、隧道完全對齊
 *    - 嚴格執行四大建築工程級約束（Architect Constraints）：
 *      (1) 4.0 單位結構模數網格（100×100 扣除 12m 馬路與 4m 人行道 → 68×68 = 17×17 結構格，0.4m 外牆 + 0.6×0.6m 轉角柱）
 *      (2) 重力與承重合法性（階梯退縮 100% 內縮，懸挑必生成落地斜撐鋼柱或巨型立柱）
 *      (3) 8×8（2×2 結構格）垂直貫通核心筒（雙跑剪刀梯 0.2m×0.3m 銜接 3.6m/4.2m 層高 ＋ 電梯井）
 *      (4) 標準化 4.0×3.6 立面單元（門洞 1.2×2.2 貼齊樓板，窗戶離地 1.0m 寬 2.4×高 1.8m 含框與玻璃）
 *    - 完整實作七大都市分區與地標：
 *      [0] 中央 2×2 核心地標【蒼穹通訊塔與環形金融中心】（外徑 144 / 內徑 64 八邊形中庭 + 16 斜向桁架 + 180m 雙子塔 + 54/108/151.2m 三層空中連廊）
 *      [1] 摩天商業金融區（約 60 區塊，L/工/十字/切角平面，22~38 層，三種幕牆模組，女兒牆/停機坪/HVAC/天線）
 *      [2] 高密度商住混合區（約 110 區塊，8m 十字柏油內巷四等分，4.2m 挑高商鋪 + 1.2m 外挑陽台 + 屋頂高差 ≤ 3.6m 含消防鐵梯）
 *      [3] 現代科技園區與退台式公寓（約 80 區塊，每 3 層內縮 4m 露天戰術露台 + 下沉中庭 + 15° 車庫坡道）
 *      [4] 臨海自動化貨櫃港口與工業倉儲區（約 70 區塊，ISO 40呎 12.0×2.4×2.6 貨櫃陣列 + 3.2m 通道 + 24m 軌距藍色龍門吊 + 60×40 鋼構倉庫 + 西側地下隧道）
 *      [5] 都市高架橋與立體交通樞紐網（X=±500, Z=±500 四線高架 y=10.8m，橋寬 16m，每 32m 中央 T 型橋墩，每 300m 上下匝道與人行天橋）
 *      [6] 市政中心廣場（八角乾涸噴水池/沙包工事/野戰醫療帳篷/軍事路障）與邊界 14.4m 防爆隔離牆＋瞭望哨塔
 * ============================================================================
 */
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
        viaductHeight: 10.8,       // 都市高架橋面高 10.8（3 層模數）
        viaductWidth: 16.0,        // 高架橋面寬 16.0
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
        westHillMaxX: -700.0
    });

    // 與 09 號模組完全一致的西側地下隧道參數
    const WEST_TUNNEL_SPEC = Object.freeze({
        transverseZ: [-450.0, 0.0, 450.0],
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

    // 七大都市分區代碼
    const DISTRICT_TYPES = Object.freeze({
        CORE_LANDMARK: 'core_skyline_landmark',         // 0. 中央 2×2 蒼穹通訊塔與環形金融中心（4 區塊）
        FINANCIAL_CBD: 'skyscraper_financial_cbd',      // 1. 摩天商業金融區（~60 區塊）
        MIXED_COMMERCIAL: 'high_density_mixed_use',     // 2. 高密度商住混合區（~110 區塊）
        TECH_TERRACED: 'modern_tech_terraced_park',     // 3. 現代科技園區與退台式公寓（~80 區塊）
        CONTAINER_PORT: 'coastal_container_port',       // 4. 臨海自動化貨櫃港口與工業倉儲區（~70 區塊）
        VIADUCT_CORRIDOR: 'urban_viaduct_corridor',     // 5. 都市高架橋與立體交通樞紐網（線性 40 區塊）
        CIVIC_PLAZA: 'civic_center_plaza'               // 6. 市政中心廣場與邊界節點（~36 區塊）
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
    // 6. 20 × 20 街區分區規劃器（400 個 100 × 100 區塊）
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
        // 註：高架橋橫跨這些線性區塊上方 (y = 10.8m)，其下方保留低矮街區或輔助設施，總計約 40 個線性區塊
        if (isViaductX || isViaductZ) {
            return DISTRICT_TYPES.VIADUCT_CORRIDOR;
        }

        // [4] 臨海自動化貨櫃港口與工業倉儲區：西側 gx ∈ [0..3]（共 80 格扣除高架/廣場後約 70 區塊）
        if (gx <= 3) {
            return DISTRICT_TYPES.CONTAINER_PORT;
        }

        // [1] 摩天商業金融區：中央地標四周環帶 gx ∈ [6..13], gz ∈ [6..13]（約 60 區塊）
        if (gx >= 6 && gx <= 13 && gz >= 6 && gz <= 13) {
            return DISTRICT_TYPES.FINANCIAL_CBD;
        }

        // [3] 現代科技園區與退台式公寓：北側 gz <= 6（約 80 區塊）
        if (gz <= 6) {
            return DISTRICT_TYPES.TECH_TERRACED;
        }

        // [2] 高密度商住混合區：東側與南側剩餘街區（約 110 區塊）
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
         * 驗證多層平面遮罩的重力合法性：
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
         * 若存在合法懸挑結構（Cantilever），自動在懸挑外緣節點生成落地鋼柱或斜撐支撐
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
         * 標準化立面單元（4.0 寬 × floorH 高）：
         * - 'door': 正中央 1.2 × 2.2 門洞，底部貼齊樓板
         * - 'window': 離地 1.0 處 2.4 × 1.8 窗洞 + 金屬窗框 + 玻璃
         * - 'curtain': 現代玻璃帷幕牆單元 + 金屬橫豎框
         * - 'shopfront': 商住底層臨街商鋪（櫥窗/捲簾門/統一店招雨棚）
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

                // 金屬門框裝飾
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

                // 金屬窗框與雙層玻璃（不阻擋子彈穿透，視覺呈現真實窗框與玻璃厚度）
                const glassW = alongX ? winW : 0.06;
                const glassD = alongX ? 0.06 : winW;
                this.batch.addBox(
                    'tinted_glass', this.materials.tintedGlass,
                    cx, baseY + sillH + winH * 0.5, cz,
                    glassW, winH - 0.12, glassD
                );
                // 中央豎向窗梃
                this.batch.addBox(
                    'dark_steel', this.materials.darkSteel,
                    cx, baseY + sillH + winH * 0.5, cz,
                    alongX ? 0.08 : 0.14, winH, alongX ? 0.14 : 0.08
                );
                return;
            }

            if (facadeType === 'shopfront') {
                // 商住區底層挑高 4.2 臨街商鋪：左側玻璃櫥窗 + 右側店鋪入口 + 統一店招雨棚
                addWallSeg('shop_head', 0, baseY + 2.8, M, floorH - 2.8, null, null, true);
                addWallSeg('shop_sill', -0.7, baseY, 2.2, 0.7, null, null, true);
                this.batch.addBox(
                    'tinted_glass', this.materials.tintedGlass,
                    alongX ? cx - 0.7 : cx, baseY + 1.75, alongX ? cz : cz - 0.7,
                    alongX ? 2.1 : 0.08, 2.1, alongX ? 0.08 : 2.1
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
         * 建構 8 × 8 單位（2 × 2 結構格）垂直貫通核心筒（Core）：
         * 從 1 樓筆直貫通到天台，內含雙跑剪刀式樓梯（階高 0.2、階深 0.3）與電梯井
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
                        'concrete', this.materials.concrete,
                        coreCenterX + corners[c][0] * colOffset,
                        currentY + fh * 0.5,
                        coreCenterZ + corners[c][1] * colOffset,
                        C.columnSize, fh, C.columnSize
                    );
                }

                // 核心筒外圍剪力牆：南側設 1.2 × 2.2 標準防火門洞連通樓層走廊
                this.buildFacadeModule(fPrefix + '_n', coreCenterX - 2.0, currentY, coreCenterZ - halfCore, 'x', fh, 'concrete', this.materials.concrete, 'solid', false);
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
                    skipVisual: true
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
                    skipVisual: true
                });

                // 東半部（x ∈ [0.2, 3.6]）：雙電梯井隔牆與不鏽鋼電梯門框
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

            // 1. 生成該層樓板（按連續 X 條帶合併減少碰撞盒數量）
            for (let iz = 0; iz < N; iz++) {
                let runStart = -1;
                for (let ix = 0; ix <= N; ix++) {
                    const active = (ix < N) && mask[ix][iz];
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

                    // 退台露台自動護欄（若為上層退縮露出的下層屋頂）
                    if (opts.addTerraceRailings && !isCoreCell) {
                        const railH = C.glassRailHeight;
                        if (iz > 0 && !mask[ix][iz - 1] && opts.lowerMask && opts.lowerMask[ix][iz - 1]) {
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
                    }
                }
            }
        }
    }

    // ========================================================================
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

            this._blockRegistry = [];
            this._disposables = [];
            this._unsubscribers = [];
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') return optsMapId;
            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (isRange || stateMap === 'firing_range') return 'firing_range';
                if (stateMap === 'warzone_ruined_street_legacy') return 'warzone_ruined_street_legacy';
                if (stateMap && typeof stateMap === 'string') return stateMap;
            }
            return 'warzone_industrial_2000';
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
                this._buildIndoorRangeStructure();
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
            if (this.currentMapId === 'warzone_industrial_2000') {
                if (x >= this.westHeightmap.minX && x <= this.westHeightmap.maxX) {
                    return this.westHeightmap.sampleHeight(x, z);
                }
                return 0.0;
            }
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                return this.terrain.getHeightAt(x, z);
            }
            return 0.0;
        }

        getHeightAt(x, z) {
            return this._getGroundHeight(x, z);
        }

        getWalkableSurfaceHeightAt(x, z, currentY) {
            let bestY = this._getGroundHeight(x, z);
            if (this.currentMapId === 'warzone_industrial_2000') {
                const tInfo = this.westHeightmap.evaluateTunnel(x, z);
                if (tInfo) {
                    if (tInfo.kind === 'portal') bestY = tInfo.floorY;
                    else if (tInfo.kind === 'shaft' && typeof currentY === 'number' && currentY < -0.8) {
                        bestY = tInfo.floorY;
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
                    const t = clamp(
                        r.axis === 'x' ? (x - r.start) / (r.end - r.start) : (z - r.start) / (r.end - r.start),
                        0, 1
                    );
                    topY = lerp(r.startY, r.endY, t);
                }
                if (topY <= refY + 0.85 && topY > bestY) {
                    bestY = topY;
                }
            }
            return bestY;
        }

        getBlockInfoAt(x, z) {
            const gx = clamp(Math.floor((x + BATTLEFIELD_BOUNDS.halfSize) / 100.0), 0, 19);
            const gz = clamp(Math.floor((z + BATTLEFIELD_BOUNDS.halfSize) / 100.0), 0, 19);
            return this._blockRegistry[gz * 20 + gx] || null;
        }

        getDistrictAt(x, z) {
            const info = this.getBlockInfoAt(x, z);
            return info ? info.district : DISTRICT_TYPES.FINANCIAL_CBD;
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
                beaconRed: makeStd({ color: 0xff2a2a, emissive: 0xff1e1e, emissiveIntensity: 1.6, roughness: 0.3 })
            };
        }

        // ====================================================================
        // 9. 2000 × 2000 都市戰場主建構流程（400 區塊全覆蓋）
        // ====================================================================

        _buildProceduralUrbanBattlefield() {
            const THREE = global.THREE;
            const materials = this._createUrbanMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this._blockRegistry = new Array(400);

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

            // 6. 西側沿海丘陵與地下混凝土隧道網（與 09_map_terrain_ground.js 座標完全一致）
            this._buildWestPortHillsAndBunkerTunnels(materials, batch);

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // --------------------------------------------------------------------
        // 全圖 20 × 20 街區道路網（12m 雙向馬路 + 4m 人行道）
        // --------------------------------------------------------------------
        _buildUrbanRoadAndSidewalkGrid(materials, batch) {
            // 21 條南北向道路（X = -1000, -900, ..., +1000，每條寬 12.0m，Y = 0.0 對齊 09 地面 Y = -0.12）
            for (let i = 0; i <= 20; i++) {
                const rx = -1000.0 + i * 100.0;
                batch.addBox('asphalt', materials.asphalt, rx, 0.01, 0.0, 12.0, 0.04, 2000.0, 0);
            }
            // 21 條東西向道路（Z = -1000, -900, ..., +1000）
            for (let j = 0; j <= 20; j++) {
                const rz = -1000.0 + j * 100.0;
                batch.addBox('asphalt', materials.asphalt, 0.0, 0.015, rz, 2000.0, 0.04, 12.0, Math.PI * 0.5);
            }

            // 每個非中央地標區塊的 76 × 76 人行道基底（扣除外圍 12m 馬路後 88 × 88，再向內 4m 為 68 × 68 可建地）
            for (let gz = 0; gz < 20; gz++) {
                for (let gx = 0; gx < 20; gx++) {
                    if ((gx === 9 || gx === 10) && (gz === 9 || gz === 10)) continue;
                    // 西側丘陵非平坦碼頭區塊由地形網格覆蓋
                    if (gx <= 2 && (gz % 2 !== 0)) continue;
                    const cx = -950.0 + gx * 100.0;
                    const cz = -950.0 + gz * 100.0;
                    batch.addBox('sidewalk', materials.sidewalk, cx, 0.07, cz, 88.0, 0.14, 88.0, 0);
                }
            }
        }

        // --------------------------------------------------------------------
        // [6b] 地圖邊界防線（X = ±1000, Z = ±1000，高 14.4m 防爆牆 + 瞭望哨塔）
        // --------------------------------------------------------------------
        _buildCityPerimeterDefense(materials, batch) {
            const H = ARCHITECT_CONSTRAINTS.perimeterWallHeight; // 14.4
            const T = 1.6;
            const segLen = 20.0;

            // 四邊 14.4m 預製混凝土防爆隔離牆 + 每 20m 扶壁柱
            for (let pos = -990.0; pos <= 990.0; pos += segLen) {
                // 北牆 Z = -1000
                this._registerElement({
                    id: 'perim_n_' + pos, kind: 'perimeter_wall',
                    x: pos, z: -1000.0, width: segLen, height: H, depth: T, baseY: 0.0,
                    matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                });
                // 南牆 Z = +1000
                this._registerElement({
                    id: 'perim_s_' + pos, kind: 'perimeter_wall',
                    x: pos, z: 1000.0, width: segLen, height: H, depth: T, baseY: 0.0,
                    matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                });
                // 西牆 X = -1000
                this._registerElement({
                    id: 'perim_w_' + pos, kind: 'perimeter_wall',
                    x: -1000.0, z: pos, width: T, height: H, depth: segLen, baseY: 0.0,
                    matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                });
                // 東牆 X = +1000
                this._registerElement({
                    id: 'perim_e_' + pos, kind: 'perimeter_wall',
                    x: 1000.0, z: pos, width: T, height: H, depth: segLen, baseY: 0.0,
                    matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                });

                // 扶壁加勁柱
                batch.addBox('concrete', materials.concrete, pos, H * 0.5, -999.0, 1.0, H, 1.2);
                batch.addBox('concrete', materials.concrete, pos, H * 0.5, 999.0, 1.0, H, 1.2);
                batch.addBox('concrete', materials.concrete, -999.0, H * 0.5, pos, 1.2, H, 1.0);
                batch.addBox('concrete', materials.concrete, 999.0, H * 0.5, pos, 1.2, H, 1.0);
            }

            // 每 200m 配置一座鋼結構瞭望哨塔（塔頂平台高 18.0m）
            for (let p = -1000.0; p <= 1000.0; p += 200.0) {
                const towerCoords = [
                    [p, -994.0], [p, 994.0], [-994.0, p], [994.0, p]
                ];
                for (let k = 0; k < towerCoords.length; k++) {
                    const tx = towerCoords[k][0];
                    const tz = towerCoords[k][1];
                    const legs = [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]];
                    for (let l = 0; l < 4; l++) {
                        batch.addBox('dark_steel', materials.darkSteel, tx + legs[l][0], 9.0, tz + legs[l][1], 0.45, 18.0, 0.45);
                    }
                    // 哨塔觀測平台與胸牆
                    this._registerElement({
                        id: 'watchtower_deck_' + p + '_' + k, kind: 'watchtower_platform',
                        x: tx, z: tz, width: 6.4, height: 0.4, depth: 6.4, baseY: 17.6,
                        matKey: 'dark_steel', material: materials.darkSteel, blocksMovement: true, blocksBullets: true
                    });
                    batch.addBox('concrete_dark', materials.concreteDark, tx, 18.6, tz - 3.0, 6.4, 1.2, 0.3);
                    batch.addBox('concrete_dark', materials.concreteDark, tx, 18.6, tz + 3.0, 6.4, 1.2, 0.3);
                    batch.addBox('concrete_dark', materials.concreteDark, tx - 3.0, 18.6, tz, 0.3, 1.2, 6.4);
                    batch.addBox('concrete_dark', materials.concreteDark, tx + 3.0, 18.6, tz, 0.3, 1.2, 6.4);
                    batch.addBox('dark_steel', materials.darkSteel, tx, 21.2, tz, 6.8, 0.3, 6.8);
                }
            }
        }

        // --------------------------------------------------------------------
        // [0] 全圖唯一核心地標：【蒼穹通訊塔與環形金融中心】（中央 2 × 2 區塊，200 × 200）
        // --------------------------------------------------------------------
        _buildCoreSkylineLandmark(materials, batch) {
            // 中央廣場鋪裝（192 × 192）
            batch.addBox('sidewalk', materials.sidewalk, 0.0, 0.08, 0.0, 192.0, 0.16, 192.0);

            // 1. 正八邊形下沉式玻璃中庭商場：外徑 144 (R_out = 72)，內徑 64 (R_in = 32)，高 3 層 (10.8 單位)
            const rOut = 72.0;
            const rIn = 32.0;
            const ringMidR = (rOut + rIn) * 0.5; // 52.0
            const ringRadialDepth = rOut - rIn;  // 40.0
            const segWidth = 2 * ringMidR * Math.tan(Math.PI / 8); // ~43.08

            for (let side = 0; side < 8; side++) {
                const angle = side * (Math.PI / 4);
                const sinA = Math.sin(angle);
                const cosA = Math.cos(angle);

                // 三層環形開放式走廊樓板（1F: 0.0, 2F: 3.6, 3F: 7.2, 屋頂觀景環: 10.8）
                for (let floor = 0; floor <= 3; floor++) {
                    const fy = floor * 3.6;
                    const cx = sinA * ringMidR;
                    const cz = cosA * ringMidR;
                    this._registerElement({
                        id: 'core_mall_ring_s' + side + '_f' + floor,
                        kind: 'landmark_mall_slab',
                        x: cx, z: cz,
                        width: segWidth, height: 0.35, depth: ringRadialDepth,
                        baseY: fy, rotY: angle,
                        matKey: 'concrete', material: materials.concrete,
                        blocksMovement: true, blocksBullets: true
                    });

                    // 內環 1.1m 鋼化玻璃護欄（二、三層開放式走廊）
                    if (floor >= 1 && floor <= 3) {
                        const railX = sinA * (rIn + 0.3);
                        const railZ = cosA * (rIn + 0.3);
                        const innerChord = 2 * rIn * Math.tan(Math.PI / 8);
                        this._registerElement({
                            id: 'core_mall_rail_s' + side + '_f' + floor,
                            kind: 'landmark_glass_rail',
                            x: railX, z: railZ,
                            width: innerChord, height: 1.1, depth: 0.16,
                            baseY: fy + 0.35, rotY: angle,
                            matKey: 'tinted_glass', material: materials.tintedGlass,
                            surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                        });
                    }
                }

                // 外環玻璃幕牆（東西南北四正方向底層留出 12m 中庭大門入口）
                const isMainEntrance = (side % 2 === 0);
                const outerX = sinA * (rOut - 0.3);
                const outerZ = cosA * (rOut - 0.3);
                const outerChord = 2 * rOut * Math.tan(Math.PI / 8);
                if (!isMainEntrance) {
                    batch.addBox(
                        'curtain_blue', materials.curtainBlue,
                        outerX, 5.4, outerZ,
                        outerChord, 10.8, 0.35, angle
                    );
                } else {
                    // 入口上方 2F-3F 玻璃幕牆（底層 0~3.6m 開放進入中庭）
                    batch.addBox(
                        'curtain_blue', materials.curtainBlue,
                        outerX, 7.2, outerZ,
                        outerChord, 7.2, 0.35, angle
                    );
                }
            }

            // 環形商場連通 1F -> 2F -> 3F 的對稱斜坡電扶梯（東側與西側）
            const escalatorSides = [-1, 1];
            for (let e = 0; e < escalatorSides.length; e++) {
                const dir = escalatorSides[e];
                // 1F -> 2F (y: 0.35 -> 3.95)
                this._registerElement({
                    id: 'core_esc_1_2_' + e, kind: 'landmark_ramp',
                    x: dir * 50.0, z: -8.0, width: 3.2, height: 0.25, depth: 12.0,
                    baseY: 2.02, rotX: Math.atan2(3.6, 12.0),
                    matKey: 'dark_steel', material: materials.darkSteel,
                    blocksMovement: true, blocksBullets: true,
                    ramp: { axis: 'z', start: -14.0, end: -2.0, startY: 0.35, endY: 3.95 }
                });
                // 2F -> 3F (y: 3.95 -> 7.55)
                this._registerElement({
                    id: 'core_esc_2_3_' + e, kind: 'landmark_ramp',
                    x: dir * 50.0, z: 8.0, width: 3.2, height: 0.25, depth: 12.0,
                    baseY: 5.62, rotX: -Math.atan2(3.6, 12.0),
                    matKey: 'dark_steel', material: materials.darkSteel,
                    blocksMovement: true, blocksBullets: true,
                    ramp: { axis: 'z', start: 2.0, end: 14.0, startY: 7.55, endY: 3.95 }
                });
            }

            // 2. 外圍 16 根斜向巨型鋼骨桁架均勻支撐
            for (let t = 0; t < 16; t++) {
                const theta = (t / 16) * Math.PI * 2;
                const rBase = 80.0;
                const rTop = 71.5;
                const midR = (rBase + rTop) * 0.5;
                const leanAngle = Math.atan2(rBase - rTop, 11.4);
                batch.addBox(
                    'dark_steel', materials.darkSteel,
                    Math.sin(theta) * midR, 5.7, Math.cos(theta) * midR,
                    0.95, 13.8, 0.95,
                    theta, -leanAngle
                );
            }

            // 3. 中庭正中央：雙子結構通訊塔（總高 180 單位 = 50 層模數高，四根主承重鋼柱 + X 型抗風斜撐）
            const towerOffsetsX = [-12.0, 12.0]; // 西塔 X=-12, 東塔 X=+12，各自平面 12 × 16 單位
            const towerW = 12.0;
            const towerD = 16.0;
            const towerH = 180.0;

            for (let tw = 0; tw < 2; tw++) {
                const tx = towerOffsetsX[tw];
                const tag = tw === 0 ? 'west' : 'east';

                // 塔身核心玻璃幕牆井筒
                this._registerElement({
                    id: 'core_twin_shaft_' + tag, kind: 'landmark_tower_body',
                    x: tx, z: 0.0, width: towerW - 1.2, height: towerH, depth: towerD - 1.2,
                    baseY: 0.0,
                    matKey: 'curtain_exo', material: materials.curtainExo,
                    surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                });

                // 四根主承重巨型鋼柱（1.2 × 1.2 貫通 180m）
                const hw = towerW * 0.5;
                const hd = towerD * 0.5;
                const cols = [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]];
                for (let c = 0; c < 4; c++) {
                    batch.addBox(
                        'dark_steel', materials.darkSteel,
                        tx + cols[c][0], towerH * 0.5, cols[c][1],
                        1.2, towerH, 1.2
                    );
                }

                // 每 18m（5 層模數）一組 X 型抗風斜撐與水平環樑
                for (let y = 0; y < towerH; y += 18.0) {
                    const segH = 18.0;
                    const diagAngle = Math.atan2(towerD, segH);
                    const diagLen = Math.hypot(towerD, segH);
                    // 東西立面 X 型抗風斜撐
                    batch.addBox('dark_steel', materials.darkSteel, tx - hw, y + segH * 0.5, 0, 0.45, diagLen, 0.45, 0, diagAngle);
                    batch.addBox('dark_steel', materials.darkSteel, tx - hw, y + segH * 0.5, 0, 0.45, diagLen, 0.45, 0, -diagAngle);
                    batch.addBox('dark_steel', materials.darkSteel, tx + hw, y + segH * 0.5, 0, 0.45, diagLen, 0.45, 0, diagAngle);
                    batch.addBox('dark_steel', materials.darkSteel, tx + hw, y + segH * 0.5, 0, 0.45, diagLen, 0.45, 0, -diagAngle);
                    // 水平鋼環樑
                    batch.addBox('dark_steel', materials.darkSteel, tx, y + segH, 0, towerW + 0.6, 0.55, towerD + 0.6);
                }

                // 塔頂通訊桅杆與航空障礙紅燈（180m -> 212m）
                batch.addCylinder('dark_steel', materials.darkSteel, tx, 196.0, 0, 0.25, 1.1, 32.0, 12);
                batch.addBox('beacon_red', materials.beaconRed, tx, 212.5, 0, 0.9, 0.9, 0.9);
            }

            // 4. 三座桁架式玻璃空中連廊：精準設於 54.0 (15層)、108.0 (30層)、151.2 (42層)
            const bridgeElevations = [54.0, 108.0, 151.2];
            const bridgeSpan = 13.2; // 精準對接兩塔內壁開口（X ∈ [-6.6, +6.6]）
            const bridgeDepth = 6.4;
            const bridgeClearH = 3.6;

            for (let b = 0; b < bridgeElevations.length; b++) {
                const by = bridgeElevations[b];
                // 連廊樓板（可站立對槍）
                this._registerElement({
                    id: 'core_skybridge_floor_' + b, kind: 'landmark_skybridge',
                    x: 0.0, z: 0.0, width: bridgeSpan, height: 0.4, depth: bridgeDepth,
                    baseY: by,
                    matKey: 'concrete', material: materials.concrete,
                    blocksMovement: true, blocksBullets: true
                });
                // 連廊頂棚
                this._registerElement({
                    id: 'core_skybridge_roof_' + b, kind: 'landmark_skybridge_roof',
                    x: 0.0, z: 0.0, width: bridgeSpan, height: 0.35, depth: bridgeDepth,
                    baseY: by + bridgeClearH,
                    matKey: 'dark_steel', material: materials.darkSteel,
                    blocksMovement: true, blocksBullets: true
                });
                // 兩側玻璃護欄與鋼桁架
                this._registerElement({
                    id: 'core_skybridge_glass_n_' + b, kind: 'landmark_glass_rail',
                    x: 0.0, z: -bridgeDepth * 0.5 + 0.1, width: bridgeSpan, height: bridgeClearH, depth: 0.14,
                    baseY: by + 0.4,
                    matKey: 'tinted_glass', material: materials.tintedGlass,
                    surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                });
                this._registerElement({
                    id: 'core_skybridge_glass_s_' + b, kind: 'landmark_glass_rail',
                    x: 0.0, z: bridgeDepth * 0.5 - 0.1, width: bridgeSpan, height: bridgeClearH, depth: 0.14,
                    baseY: by + 0.4,
                    matKey: 'tinted_glass', material: materials.tintedGlass,
                    surfaceType: 'glass', blocksMovement: true, blocksBullets: false
                });
            }

            // 5. 底層中庭直達高空連廊的高速工業貨梯平台與垂直軌道（Z = -11.0 雙塔中央連通井）
            batch.addBox('dark_steel', materials.darkSteel, -2.6, 78.0, -11.0, 0.35, 156.0, 0.35);
            batch.addBox('dark_steel', materials.darkSteel, 2.6, 78.0, -11.0, 0.35, 156.0, 0.35);
            // 底部登梯平台（Y = 0.35）與各連廊接駁平台（54.0 / 108.0 / 151.2）
            const hoistStops = [0.35, 54.0, 108.0, 151.2];
            for (let s = 0; s < hoistStops.length; s++) {
                this._registerElement({
                    id: 'core_hoist_dock_' + s, kind: 'landmark_hoist_platform',
                    x: 0.0, z: -10.5, width: 5.6, height: 0.32, depth: 5.0,
                    baseY: hoistStops[s],
                    matKey: 'dark_steel', material: materials.darkSteel,
                    surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                });
            }
        }

        // --------------------------------------------------------------------
        // [5] 都市高架橋與立體交通樞紐網（X = ±500, Z = ±500，高 10.8m，橋寬 16m）
        // --------------------------------------------------------------------
        _buildUrbanViaductNetwork(materials, batch) {
            const H = ARCHITECT_CONSTRAINTS.viaductHeight;          // 10.8 (3 層模數)
            const W = ARCHITECT_CONSTRAINTS.viaductWidth;           // 16.0
            const pierStep = ARCHITECT_CONSTRAINTS.viaductPierSpacing; // 32.0 (8 模數)
            const axes = [-500.0, 500.0];

            // 1. 南北向高架快速路（X = -500, X = +500）與 東西向高架快速路（Z = -500, Z = +500）
            for (let a = 0; a < axes.length; a++) {
                const pos = axes[a];

                // 分段橋面結構（每段 40m，保證精確空間網格查詢）
                for (let seg = -980.0; seg <= 980.0; seg += 40.0) {
                    // 南北向橋面 (X = pos)
                    this._registerElement({
                        id: 'viaduct_ns_deck_' + a + '_' + seg, kind: 'viaduct_deck',
                        x: pos, z: seg, width: W, height: 0.9, depth: 40.0, baseY: H - 0.9,
                        matKey: 'asphalt', material: materials.asphalt, blocksMovement: true, blocksBullets: true
                    });
                    // 兩側 1.1m 防撞護欄與中央隔離帶
                    this._registerElement({
                        id: 'viaduct_ns_rail_w_' + a + '_' + seg, kind: 'viaduct_barrier',
                        x: pos - W * 0.5 + 0.35, z: seg, width: 0.7, height: 1.1, depth: 40.0, baseY: H,
                        matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                    });
                    this._registerElement({
                        id: 'viaduct_ns_rail_e_' + a + '_' + seg, kind: 'viaduct_barrier',
                        x: pos + W * 0.5 - 0.35, z: seg, width: 0.7, height: 1.1, depth: 40.0, baseY: H,
                        matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                    });
                    batch.addBox('concrete_dark', materials.concreteDark, pos, H + 0.45, seg, 0.6, 0.9, 40.0);

                    // 東西向橋面 (Z = pos，在交匯處稍微錯開 0.02 避免重疊閃爍)
                    this._registerElement({
                        id: 'viaduct_ew_deck_' + a + '_' + seg, kind: 'viaduct_deck',
                        x: seg, z: pos, width: 40.0, height: 0.9, depth: W, baseY: H - 0.88,
                        matKey: 'asphalt', material: materials.asphalt, blocksMovement: true, blocksBullets: true
                    });
                    // 東西向防撞護欄（避開與南北向橋面交叉口 ±8m，防止擋住十字高架車道）
                    if (Math.abs(seg - (-500.0)) > 16.0 && Math.abs(seg - 500.0) > 16.0) {
                        this._registerElement({
                            id: 'viaduct_ew_rail_n_' + a + '_' + seg, kind: 'viaduct_barrier',
                            x: seg, z: pos - W * 0.5 + 0.35, width: 40.0, height: 1.1, depth: 0.7, baseY: H + 0.02,
                            matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                        });
                        this._registerElement({
                            id: 'viaduct_ew_rail_s_' + a + '_' + seg, kind: 'viaduct_barrier',
                            x: seg, z: pos + W * 0.5 - 0.35, width: 40.0, height: 1.1, depth: 0.7, baseY: H + 0.02,
                            matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                        });
                    }
                }

                // 2. 每 32 單位（8 結構模數）在橋面中央隔離帶正下方精準立起 T 型鋼筋混凝土橋墩
                for (let p = -960.0; p <= 960.0; p += pierStep) {
                    // 避開十字路口正中心交匯點，改在 ±16m 處落墩，絕不擋住下方雙向車道
                    if (Math.abs(p - (-500.0)) < 14.0 || Math.abs(p - 500.0) < 14.0) continue;

                    // 南北向橋墩（立於 X = pos 中央隔離帶下方）
                    this._registerElement({
                        id: 'pier_ns_' + a + '_' + p, kind: 'viaduct_pier',
                        x: pos, z: p, width: 1.8, height: H - 1.8, depth: 2.2, baseY: 0.0,
                        matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                    });
                    // T 型蓋樑橫擔（支撐 16m 橋面）
                    batch.addBox('concrete', materials.concrete, pos, H - 1.35, p, W - 0.8, 0.9, 2.4);

                    // 東西向橋墩（立於 Z = pos 中央隔離帶下方）
                    this._registerElement({
                        id: 'pier_ew_' + a + '_' + p, kind: 'viaduct_pier',
                        x: p, z: pos, width: 2.2, height: H - 1.8, depth: 1.8, baseY: 0.0,
                        matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                    });
                    batch.addBox('concrete', materials.concrete, p, H - 1.35, pos, 2.4, 0.9, W - 0.8);
                }

                // 3. 每 300 單位設置標準坡度上下匝道與人行天橋（Z / X = -600, -300, 0, 300, 600）
                const rampStations = [-600.0, -300.0, 0.0, 300.0, 600.0];
                for (let r = 0; r < rampStations.length; r++) {
                    const st = rampStations[r];
                    const rampLen = 72.0; // 水平長 72m 升至 10.8m（坡度 15%，標準可步行/行車匝道）
                    const slopeAng = Math.atan2(H, rampLen);
                    const hypLen = Math.hypot(rampLen, H);

                    // 平行貼合於南北向高架外側（X = pos + 10.5）的上下匝道
                    const rx = pos + 10.5;
                    const rzCenter = st + rampLen * 0.5;
                    this._registerElement({
                        id: 'viaduct_ramp_ns_' + a + '_' + r, kind: 'viaduct_ramp',
                        x: rx, z: rzCenter, width: 4.8, height: 0.45, depth: hypLen,
                        baseY: H * 0.5 - 0.22, rotX: slopeAng,
                        matKey: 'asphalt_plain', material: materials.asphaltPlain,
                        blocksMovement: true, blocksBullets: true,
                        ramp: { axis: 'z', start: st, end: st + rampLen, startY: 0.0, endY: H }
                    });
                    // 匝道支撐墩柱（防止懸空）
                    batch.addBox('concrete_dark', materials.concreteDark, rx, H * 0.25, st + rampLen * 0.5, 1.4, H * 0.5, 1.4);
                    batch.addBox('concrete_dark', materials.concreteDark, rx, H * 0.45, st + rampLen * 0.9, 1.4, H * 0.9, 1.4);

                    // 跨街人行天橋（寬 3.2m，高 6.0m，兩側帶直通階梯）
                    const pbZ = st - 24.0;
                    this._registerElement({
                        id: 'ped_bridge_' + a + '_' + r, kind: 'pedestrian_overpass',
                        x: pos, z: pbZ, width: 28.0, height: 0.35, depth: 3.2, baseY: 6.0,
                        matKey: 'dark_steel', material: materials.darkSteel,
                        surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                    });
                    // 人行天橋兩側階梯（X = pos ± 14.0，沿 Z 向落地）
                    const stairRun = 12.0;
                    const stairAng = Math.atan2(6.0, stairRun);
                    for (const sideSign of [-1, 1]) {
                        this._registerElement({
                            id: 'ped_stair_' + a + '_' + r + '_' + sideSign, kind: 'pedestrian_stair',
                            x: pos + sideSign * 14.0, z: pbZ + 1.6 + stairRun * 0.5,
                            width: 2.6, height: 0.3, depth: Math.hypot(stairRun, 6.0),
                            baseY: 3.0 - 0.15, rotX: stairAng,
                            matKey: 'dark_steel', material: materials.darkSteel,
                            surfaceType: 'steel', blocksMovement: true, blocksBullets: true,
                            ramp: { axis: 'z', start: pbZ + 1.6, end: pbZ + 1.6 + stairRun, startY: 6.0, endY: 0.0 }
                        });
                    }
                }
            }
        }

        // 高架橋走廊下方街區（避開橋墩與橋寬，配置低矮貨運服務站與街區掩體）
        _buildViaductUnderBlock(info, materials, batch) {
            const cx = info.centerX;
            const cz = info.centerZ;
            // 在不與 X=±500 或 Z=±500 高架橋墩衝突的四個角落配置標準低層配電站與混凝土掩體
            const cornerOffsets = [[-22.0, -22.0], [22.0, -22.0], [-22.0, 22.0], [22.0, 22.0]];
            for (let i = 0; i < cornerOffsets.length; i++) {
                const bx = cx + cornerOffsets[i][0];
                const bz = cz + cornerOffsets[i][1];
                if (Math.abs(bx - (-500)) < 14 || Math.abs(bx - 500) < 14) continue;
                if (Math.abs(bz - (-500)) < 14 || Math.abs(bz - 500) < 14) continue;

                this._registerElement({
                    id: 'viaduct_substation_' + info.gx + '_' + info.gz + '_' + i,
                    kind: 'utility_substation',
                    x: bx, z: bz, width: 12.0, height: 4.8, depth: 12.0, baseY: 0.14,
                    matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                });
            }
        }

        // --------------------------------------------------------------------
        // [1] 摩天商業金融區（約 60 區塊，22 ~ 38 層，79.2 ~ 136.8 單位）
        // --------------------------------------------------------------------
        _buildFinancialCbdBlock(info, materials, batch, builder) {
            const seed = info.gx * 31 + info.gz * 17;
            const floors = 22 + Math.floor(hash2D(info.gx, info.gz, 11) * 17); // 22 ~ 38 層
            const roofY = floors * ARCHITECT_CONSTRAINTS.floorHeight;         // 79.2 ~ 136.8

            // 三種工業級幕牆模組輪換
            const styleRoll = (info.gx + info.gz) % 3;
            const wallMatKey = styleRoll === 0 ? 'curtain_blue' : (styleRoll === 1 ? 'curtain_louver' : 'curtain_exo');
            const wallMat = styleRoll === 0 ? materials.curtainBlue : (styleRoll === 1 ? materials.curtainLouver : materials.curtainExo);

            // 四種標準建築平面（L型、工字型、十字型、切角矩形）嚴格基於 17 × 17 結構格
            const shapeType = (info.gx * 3 + info.gz) % 4;
            const N = ARCHITECT_CONSTRAINTS.structuralCells; // 17
            const mask = Array.from({ length: N }, () => new Array(N).fill(false));

            for (let ix = 1; ix < N - 1; ix++) {
                for (let iz = 1; iz < N - 1; iz++) {
                    if (shapeType === 0) {
                        // 十字型 (Cross)
                        if ((ix >= 6 && ix <= 10) || (iz >= 6 && iz <= 10)) mask[ix][iz] = true;
                    } else if (shapeType === 1) {
                        // 工字型 (I-Shape)
                        if ((iz >= 2 && iz <= 5) || (iz >= 11 && iz <= 14) || (ix >= 6 && ix <= 10)) mask[ix][iz] = true;
                    } else if (shapeType === 2) {
                        // L型 (L-Shape)
                        if (ix <= 9 || iz <= 9) mask[ix][iz] = true;
                    } else {
                        // 切角矩形 (Chamfered Rectangle)
                        const dx = Math.abs(ix - 8);
                        const dz = Math.abs(iz - 8);
                        if (dx <= 6 && dz <= 6 && (dx + dz) <= 10) mask[ix][iz] = true;
                    }
                }
            }

            // 鎖定中央 2 × 2 結構格（ix ∈ {7,8}, iz ∈ {7,8}，即 8 × 8 單位）垂直貫通核心筒
            const coreIx = 7;
            const coreIz = 7;
            const coreWorldX = info.centerX - 34.0 + (coreIx + 1) * 4.0;
            const coreWorldZ = info.centerZ - 34.0 + (coreIz + 1) * 4.0;

            // 建構 1 樓大廳（含標準 1.2 × 2.2 門洞）與頂層天台（帶 1.2m 女兒牆）
            builder.buildGridFloorVolume({
                idPrefix: 'cbd_' + info.gx + '_' + info.gz + '_f0',
                blockOriginX: info.centerX, blockOriginZ: info.centerZ,
                mask: mask, baseY: 0.14, floorHeight: ARCHITECT_CONSTRAINTS.floorHeight,
                wallMatKey: wallMatKey, wallMat: wallMat, facadeStyle: 'curtain',
                isGroundFloor: true, doorIx: 8, doorIzNorth: 1, doorIzSouth: 15,
                coreIx: coreIx, coreIz: coreIz, hasGlassCollider: false
            });

            // 中段標準層塔身（高性能整體玻璃帷幕塔身 + 結構柱網，兼顧百樓千面與高幀率）
            const midFloors = floors - 2;
            if (midFloors > 0) {
                const midH = midFloors * ARCHITECT_CONSTRAINTS.floorHeight;
                const midBaseY = 0.14 + ARCHITECT_CONSTRAINTS.floorHeight;
                for (let iz = 0; iz < N; iz++) {
                    let runStart = -1;
                    for (let ix = 0; ix <= N; ix++) {
                        const active = (ix < N) && mask[ix][iz];
                        if (active && runStart < 0) runStart = ix;
                        else if (!active && runStart >= 0) {
                            const runLen = ix - runStart;
                            const wx = info.centerX - 34.0 + (runStart + runLen * 0.5) * 4.0;
                            const wz = info.centerZ - 34.0 + (iz + 0.5) * 4.0;
                            this._registerElement({
                                id: 'cbd_shaft_' + info.gx + '_' + info.gz + '_' + iz + '_' + runStart,
                                kind: 'skyscraper_shaft',
                                x: wx, z: wz, width: runLen * 4.0, height: midH, depth: 4.0,
                                baseY: midBaseY,
                                matKey: wallMatKey, material: wallMat,
                                surfaceType: 'glass', blocksMovement: true, blocksBullets: true
                            });
                            runStart = -1;
                        }
                    }
                }
            }

            // 頂層（可進入天台樓板 + 1.2m 高混凝土女兒牆）
            const topFloorBase = 0.14 + (floors - 1) * ARCHITECT_CONSTRAINTS.floorHeight;
            builder.buildGridFloorVolume({
                idPrefix: 'cbd_' + info.gx + '_' + info.gz + '_ftop',
                blockOriginX: info.centerX, blockOriginZ: info.centerZ,
                mask: mask, baseY: topFloorBase, floorHeight: ARCHITECT_CONSTRAINTS.floorHeight,
                wallMatKey: wallMatKey, wallMat: wallMat, facadeStyle: 'curtain',
                isGroundFloor: false, coreIx: coreIx, coreIz: coreIz, hasGlassCollider: false
            });

            // 垂直貫通核心筒（1F 直通天台，內含剪刀梯與電梯井）
            builder.buildVerticalCore(
                'cbd_core_' + info.gx + '_' + info.gz,
                coreWorldX, coreWorldZ,
                floors, ARCHITECT_CONSTRAINTS.floorHeight, ARCHITECT_CONSTRAINTS.floorHeight, true
            );

            // 天台樓板 + 1.2m 混凝土女兒牆 + 直升機停機坪 (H標線與防撞燈) + HVAC 空調機組 + 天線塔
            const actualRoofY = 0.14 + roofY;
            this._registerElement({
                id: 'cbd_roof_deck_' + info.gx + '_' + info.gz, kind: 'skyscraper_roof',
                x: info.centerX, z: info.centerZ, width: 44.0, height: 0.4, depth: 44.0,
                baseY: actualRoofY,
                matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
            });
            // 四周 1.2m 女兒牆
            const pH = ARCHITECT_CONSTRAINTS.parapetHeight;
            this._registerElement({ id: 'cbd_para_n_' + seed, kind: 'parapet', x: info.centerX, z: info.centerZ - 21.8, width: 44.0, height: pH, depth: 0.4, baseY: actualRoofY + 0.4, matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true });
            this._registerElement({ id: 'cbd_para_s_' + seed, kind: 'parapet', x: info.centerX, z: info.centerZ + 21.8, width: 44.0, height: pH, depth: 0.4, baseY: actualRoofY + 0.4, matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true });
            this._registerElement({ id: 'cbd_para_w_' + seed, kind: 'parapet', x: info.centerX - 21.8, z: info.centerZ, width: 0.4, height: pH, depth: 44.0, baseY: actualRoofY + 0.4, matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true });
            this._registerElement({ id: 'cbd_para_e_' + seed, kind: 'parapet', x: info.centerX + 21.8, z: info.centerZ, width: 0.4, height: pH, depth: 44.0, baseY: actualRoofY + 0.4, matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true });

            // 標準直升機停機坪（帶 H 字標線與四角紅色防撞燈）
            const hx = info.centerX + 8.0;
            const hz = info.centerZ - 6.0;
            batch.addCylinder('helipad', materials.helipad, hx, actualRoofY + 0.52, hz, 8.0, 8.0, 0.24, 24);
            // H 字白色標線
            batch.addBox('tech_white', materials.techWhite, hx - 2.2, actualRoofY + 0.66, hz, 0.7, 0.04, 5.4);
            batch.addBox('tech_white', materials.techWhite, hx + 2.2, actualRoofY + 0.66, hz, 0.7, 0.04, 5.4);
            batch.addBox('tech_white', materials.techWhite, hx, actualRoofY + 0.66, hz, 4.4, 0.04, 0.7);
            // 四角防撞紅燈
            const lampOff = [[-6.5, -6.5], [6.5, -6.5], [-6.5, 6.5], [6.5, 6.5]];
            for (let l = 0; l < 4; l++) {
                batch.addBox('beacon_red', materials.beaconRed, hx + lampOff[l][0], actualRoofY + 0.75, hz + lampOff[l][1], 0.35, 0.3, 0.35);
            }

            // HVAC 中央空調機組與通訊天線塔
            this._registerElement({
                id: 'cbd_hvac_' + seed, kind: 'hvac_unit',
                x: info.centerX - 12.0, z: info.centerZ + 12.0, width: 6.4, height: 2.2, depth: 4.0,
                baseY: actualRoofY + 0.4,
                matKey: 'warehouse_steel', material: materials.warehouseSteel, blocksMovement: true, blocksBullets: true
            });
            batch.addCylinder('dark_steel', materials.darkSteel, info.centerX - 14.0, actualRoofY + 8.4, info.centerZ - 14.0, 0.15, 0.45, 16.0, 8);
            batch.addBox('beacon_red', materials.beaconRed, info.centerX - 14.0, actualRoofY + 16.6, info.centerZ - 14.0, 0.45, 0.45, 0.45);
        }

        // --------------------------------------------------------------------
        // [2] 高密度商住混合區（約 110 區塊，8m 十字內巷四等分，4.2m 挑高商鋪 + 外挑陽台）
        // --------------------------------------------------------------------
        _buildMixedCommercialBlock(info, materials, batch, builder) {
            const cx = info.centerX;
            const cz = info.centerZ;

            // 1. 十字形 8 單位寬標準柏油內巷精準四等分（Y = 0.04）
            batch.addBox('asphalt_plain', materials.asphaltPlain, cx, 0.15, cz, 88.0, 0.04, 8.0);
            batch.addBox('asphalt_plain', materials.asphaltPlain, cx, 0.15, cz, 8.0, 0.04, 88.0);

            // 2. 四個子地塊（每個地塊 28 × 28 單位，嚴格沿 4.0 模數生成 1 棟中低層商住樓，3 ~ 9 層）
            // 相鄰建築屋頂高度差嚴格控制在 3.6 單位（1 層樓）以內，方便屋頂跳躍與消防鐵梯轉移
            const baseFloors = 4 + Math.floor(hash2D(info.gx, info.gz, 23) * 5); // 4 ~ 8 層
            const quadCenters = [
                { qx: cx - 20.0, qz: cz - 20.0, delta: 0 },
                { qx: cx + 20.0, qz: cz - 20.0, delta: 1 },
                { qx: cx - 20.0, qz: cz + 20.0, delta: 1 },
                { qx: cx + 20.0, qz: cz + 20.0, delta: 0 }
            ];

            for (let q = 0; q < 4; q++) {
                const qc = quadCenters[q];
                const floors = clamp(baseFloors + qc.delta, 3, 9);
                const bW = 24.0; // 6 個 4.0 模數
                const bD = 24.0; // 6 個 4.0 模數
                const shopH = ARCHITECT_CONSTRAINTS.shopFloorHeight; // 4.2
                const stdH = ARCHITECT_CONSTRAINTS.floorHeight;      // 3.6

                // 鎖定 8 × 8 垂直貫通核心筒（子地塊東北側）
                builder.buildVerticalCore(
                    'mixed_core_' + info.gx + '_' + info.gz + '_q' + q,
                    qc.qx + 4.0, qc.qz - 4.0,
                    floors, shopH, stdH, true
                );

                // 底層：挑高 4.2 單位臨街商鋪（6 × 6 模數外圍立面）
                for (let m = 0; m < 6; m++) {
                    const offset = -10.0 + m * 4.0;
                    // 臨內巷一側設商鋪櫥窗與店招雨棚，另一側設標準門窗
                    builder.buildFacadeModule('mx_s_n_' + q + '_' + m, qc.qx + offset, 0.14, qc.qz - bD * 0.5, 'x', shopH, 'stucco_warm', materials.stuccoWarm, 'shopfront', false);
                    builder.buildFacadeModule('mx_s_s_' + q + '_' + m, qc.qx + offset, 0.14, qc.qz + bD * 0.5, 'x', shopH, 'stucco_warm', materials.stuccoWarm, m === 2 ? 'door' : 'shopfront', false);
                    builder.buildFacadeModule('mx_s_w_' + q + '_' + m, qc.qx - bW * 0.5, 0.14, qc.qz + offset, 'z', shopH, 'stucco_warm', materials.stuccoWarm, 'shopfront', false);
                    builder.buildFacadeModule('mx_s_e_' + q + '_' + m, qc.qx + bW * 0.5, 0.14, qc.qz + offset, 'z', shopH, 'stucco_warm', materials.stuccoWarm, 'shopfront', false);
                }

                // 二層以上：住宅層 + 規則排列 1.2 單位深外挑混凝土陽台、金屬護欄與冷氣室外機位
                for (let f = 1; f < floors; f++) {
                    const fy = 0.14 + shopH + (f - 1) * stdH;
                    // 樓板
                    this._registerElement({
                        id: 'mx_slab_' + info.gx + '_' + info.gz + '_q' + q + '_f' + f,
                        kind: 'floor_slab',
                        x: qc.qx, z: qc.qz, width: bW, height: 0.28, depth: bD, baseY: fy - 0.28,
                        matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                    });

                    // 四向標準開窗外牆 + 1.2m 深外挑陽台（配落地承重邊樑）
                    for (let m = 0; m < 6; m++) {
                        const offset = -10.0 + m * 4.0;
                        builder.buildFacadeModule('mx_r_n_' + q + '_' + f + '_' + m, qc.qx + offset, fy, qc.qz - bD * 0.5, 'x', stdH, 'stucco_warm', materials.stuccoWarm, 'window', false);
                        builder.buildFacadeModule('mx_r_s_' + q + '_' + f + '_' + m, qc.qx + offset, fy, qc.qz + bD * 0.5, 'x', stdH, 'stucco_warm', materials.stuccoWarm, 'window', false);
                        builder.buildFacadeModule('mx_r_w_' + q + '_' + f + '_' + m, qc.qx - bW * 0.5, fy, qc.qz + offset, 'z', stdH, 'stucco_warm', materials.stuccoWarm, 'window', false);
                        builder.buildFacadeModule('mx_r_e_' + q + '_' + f + '_' + m, qc.qx + bW * 0.5, fy, qc.qz + offset, 'z', stdH, 'stucco_warm', materials.stuccoWarm, 'window', false);

                        // 偶數模數格配置 1.2m 深外挑陽台 + 護欄 + 冷氣室外機
                        if (m % 2 === 1) {
                            const balZ = qc.qz + bD * 0.5 + 0.6;
                            this._registerElement({
                                id: 'mx_bal_' + info.gx + '_' + info.gz + '_q' + q + '_f' + f + '_' + m,
                                kind: 'balcony_slab',
                                x: qc.qx + offset, z: balZ, width: 3.6, height: 0.22, depth: 1.2, baseY: fy - 0.22,
                                matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                            });
                            // 金屬護欄
                            batch.addBox('dark_steel', materials.darkSteel, qc.qx + offset, fy + 0.55, qc.qz + bD * 0.5 + 1.14, 3.6, 1.1, 0.08);
                            // 冷氣室外機位
                            batch.addBox('tech_white', materials.techWhite, qc.qx + offset + 1.2, fy + 0.45, qc.qz + bD * 0.5 + 0.45, 0.85, 0.65, 0.38);
                        }
                    }
                }

                // 屋頂層 + 1.2m 女兒牆 + 外部消防鐵梯（連接相鄰 3.6m 高差屋頂）
                const roofY = 0.14 + shopH + (floors - 1) * stdH;
                this._registerElement({
                    id: 'mx_roof_' + info.gx + '_' + info.gz + '_q' + q,
                    kind: 'residential_roof',
                    x: qc.qx, z: qc.qz, width: bW, height: 0.32, depth: bD, baseY: roofY - 0.32,
                    matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                });
                batch.addBox('concrete', materials.concrete, qc.qx, roofY + 0.6, qc.qz - bD * 0.5, bW, 1.2, 0.4);
                batch.addBox('concrete', materials.concrete, qc.qx, roofY + 0.6, qc.qz + bD * 0.5, bW, 1.2, 0.4);
                batch.addBox('concrete', materials.concrete, qc.qx - bW * 0.5, roofY + 0.6, qc.qz, 0.4, 1.2, bD);
                batch.addBox('concrete', materials.concrete, qc.qx + bW * 0.5, roofY + 0.6, qc.qz, 0.4, 1.2, bD);

                // 外部消防鐵梯（沿建築側牆從地面直通屋頂，方便玩家立體轉移）
                const ladderX = qc.qx - bW * 0.5 - 0.35;
                batch.addBox('dark_steel', materials.darkSteel, ladderX, roofY * 0.5, qc.qz - 4.3, 0.12, roofY + 1.2, 0.12);
                batch.addBox('dark_steel', materials.darkSteel, ladderX, roofY * 0.5, qc.qz - 3.7, 0.12, roofY + 1.2, 0.12);
                for (let ry = 0.4; ry <= roofY + 0.8; ry += 0.4) {
                    batch.addBox('dark_steel', materials.darkSteel, ladderX, ry, qc.qz - 4.0, 0.08, 0.06, 0.6);
                }
            }
        }

        // --------------------------------------------------------------------
        // [3] 現代科技園區與退台式公寓（約 80 區塊，每 3 層內縮 4m 露天戰術露台 + 下沉中庭 + 15° 坡道）
        // --------------------------------------------------------------------
        _buildTechTerracedBlock(info, materials, batch, builder) {
            const cx = info.centerX;
            const cz = info.centerZ;
            const floors = 6 + Math.floor(hash2D(info.gx, info.gz, 37) * 9); // 6 ~ 14 層 (21.6 ~ 50.4)
            const stdH = ARCHITECT_CONSTRAINTS.floorHeight; // 3.6
            const N = ARCHITECT_CONSTRAINTS.structuralCells; // 17

            // 兩棟現代主義退台建築（北翼與南翼）夾中央幾何下沉中庭
            const wings = [
                { name: 'north', zStart: 0, zEnd: 5, stepDir: -1 },
                { name: 'south', zStart: 11, zEnd: 16, stepDir: +1 }
            ];

            for (let w = 0; w < wings.length; w++) {
                const wing = wings[w];
                const coreIx = 7;
                const coreIz = wing.name === 'north' ? 1 : 14;
                const coreWorldX = cx - 34.0 + (coreIx + 1) * 4.0;
                const coreWorldZ = cz - 34.0 + (coreIz + 1) * 4.0;

                // 垂直貫通核心筒
                builder.buildVerticalCore(
                    'tech_core_' + info.gx + '_' + info.gz + '_' + wing.name,
                    coreWorldX, coreWorldZ, floors, stdH, stdH, true
                );

                // 每隔 3 層（10.8 單位）沿 4 單位網格向內退縮一格（100% 合法內縮）
                const tierMasks = [];
                for (let f = 0; f < floors; f++) {
                    const stepTier = Math.floor(f / 3);
                    const mask = Array.from({ length: N }, () => new Array(N).fill(false));
                    const zMin = wing.name === 'north' ? wing.zStart : Math.min(wing.zEnd - 2, wing.zStart + stepTier);
                    const zMax = wing.name === 'north' ? Math.max(wing.zStart + 2, wing.zEnd - stepTier) : wing.zEnd;
                    const xMin = Math.min(5, 1 + stepTier);
                    const xMax = Math.max(11, 15 - stepTier);

                    for (let ix = xMin; ix <= xMax; ix++) {
                        for (let iz = zMin; iz <= zMax; iz++) {
                            mask[ix][iz] = true;
                        }
                    }
                    // 確保核心筒 2×2 始終受實體包覆
                    for (let cxIdx = coreIx; cxIdx < coreIx + 2; cxIdx++) {
                        for (let czIdx = coreIz; czIdx < coreIz + 2; czIdx++) {
                            mask[cxIdx][czIdx] = true;
                        }
                    }
                    tierMasks.push(mask);
                }
                builder.sanitizeTierMasks(tierMasks);

                for (let f = 0; f < floors; f++) {
                    const fy = 0.14 + f * stdH;
                    builder.buildGridFloorVolume({
                        idPrefix: 'tech_' + info.gx + '_' + info.gz + '_' + wing.name + '_f' + f,
                        blockOriginX: cx, blockOriginZ: cz,
                        mask: tierMasks[f],
                        lowerMask: f > 0 ? tierMasks[f - 1] : null,
                        baseY: fy, floorHeight: stdH,
                        wallMatKey: 'tech_white', wallMat: materials.techWhite,
                        facadeStyle: f % 2 === 0 ? 'window' : 'curtain',
                        isGroundFloor: (f === 0),
                        doorIx: 8, doorIzNorth: wing.zStart, doorIzSouth: wing.zEnd,
                        coreIx: coreIx, coreIz: coreIz,
                        addTerraceRailings: (f > 0 && f % 3 === 0),
                        hasGlassCollider: false
                    });
                }

                // 頂層屋面 + 1.1m 鋼化玻璃護欄
                const topMask = tierMasks[floors - 1];
                const topRoofY = 0.14 + floors * stdH;
                for (let iz = 0; iz < N; iz++) {
                    for (let ix = 0; ix < N; ix++) {
                        if (!topMask[ix][iz]) continue;
                        const rx = cx - 34.0 + (ix + 0.5) * 4.0;
                        const rz = cz - 34.0 + (iz + 0.5) * 4.0;
                        this._registerElement({
                            id: 'tech_roof_' + info.gx + '_' + info.gz + '_' + wing.name + '_' + ix + '_' + iz,
                            kind: 'tech_roof_slab',
                            x: rx, z: rz, width: 4.0, height: 0.3, depth: 4.0, baseY: topRoofY - 0.3,
                            matKey: 'tech_white', material: materials.techWhite, blocksMovement: true, blocksBullets: true
                        });
                    }
                }
            }

            // 中央對齊的幾何下沉中庭：花崗岩花壇、玻璃採光井、精準 15 度傾角地下車庫坡道
            // 1. 花崗岩花壇掩體（對稱 4 座）
            const planterOffsets = [[-14.0, -4.0], [14.0, -4.0], [-14.0, 4.0], [14.0, 4.0]];
            for (let p = 0; p < 4; p++) {
                this._registerElement({
                    id: 'tech_planter_' + info.gx + '_' + info.gz + '_' + p, kind: 'granite_planter',
                    x: cx + planterOffsets[p][0], z: cz + planterOffsets[p][1],
                    width: 6.0, height: 0.95, depth: 2.8, baseY: 0.14,
                    matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                });
            }
            // 2. 中央玻璃採光井
            this._registerElement({
                id: 'tech_skylight_' + info.gx + '_' + info.gz, kind: 'glass_skylight',
                x: cx, z: cz, width: 8.0, height: 1.1, depth: 6.0, baseY: 0.14,
                matKey: 'tinted_glass', material: materials.tintedGlass, surfaceType: 'glass', blocksMovement: true, blocksBullets: false
            });
            // 3. 精準 15 度傾角地下車庫坡道（15° = Math.PI / 12，水平長 12.0m 下降 3.215m）
            const rampDeg15 = 15.0 * (Math.PI / 180.0);
            const rampRun = 12.0;
            const rampDrop = Math.tan(rampDeg15) * rampRun; // 3.2154m
            this._registerElement({
                id: 'tech_garage_ramp_' + info.gx + '_' + info.gz, kind: 'garage_ramp_15deg',
                x: cx + 22.0, z: cz, width: 4.8, height: 0.35, depth: rampRun / Math.cos(rampDeg15),
                baseY: 0.14 - rampDrop * 0.5 - 0.17, rotX: rampDeg15,
                matKey: 'asphalt_plain', material: materials.asphaltPlain,
                blocksMovement: true, blocksBullets: true,
                ramp: { axis: 'z', start: cz - rampRun * 0.5, end: cz + rampRun * 0.5, startY: 0.14, endY: 0.14 - rampDrop }
            });
        }

        // --------------------------------------------------------------------
        // [4] 臨海自動化貨櫃港口與工業倉儲區（約 70 區塊，ISO 40呎貨櫃 + 24m 龍門吊 + 60×40 鋼構倉庫）
        // --------------------------------------------------------------------
        _buildContainerPortBlock(info, materials, batch) {
            const cx = info.centerX;
            const cz = info.centerZ;
            const isCoastalWharf = (info.gx <= 1) || (info.gx === 2 && info.gz % 2 === 0);

            if (isCoastalWharf) {
                // 沿海一側：硬化混凝土地坪碼頭 + ISO 40呎貨櫃陣列 (12.0 × 2.4 × 2.6) + 3.2m 戰術通道 + 24m 軌距藍色龍門吊
                const groundY = this._getGroundHeight(cx, cz);
                if (groundY > 0.35) return; // 丘陵隆起處留作自然戰術高地

                // 兩組平行貨櫃陣列，每組 4 排（排距 = 2.4 + 3.2 = 5.6 單位，確保精確 3.2 單位寬戰術通道）
                const spec = CONTAINER_SPECS[0]; // 12.0 × 2.4 × 2.6
                const rowPitch = spec.width + 3.2; // 5.6
                const stackZOffsets = [-16.0, 16.0];

                for (let g = 0; g < 2; g++) {
                    const sz = cz + stackZOffsets[g];
                    for (let r = 0; r < 4; r++) {
                        const rx = cx - 22.0 + r * rowPitch;
                        const tiers = 1 + Math.floor(hash2D(info.gx * 10 + r, info.gz * 10 + g, 41) * 4); // 最多 4 層
                        for (let t = 0; t < tiers; t++) {
                            const colorHex = CONTAINER_PALETTE[(info.gx + info.gz + r + t) % CONTAINER_PALETTE.length];
                            this._registerElement({
                                id: 'port_cnt_' + info.gx + '_' + info.gz + '_g' + g + '_r' + r + '_t' + t,
                                kind: 'iso_40ft_container',
                                x: rx, z: sz,
                                width: spec.width, height: spec.height, depth: spec.depth,
                                baseY: 0.14 + t * spec.height,
                                matKey: 'container_metal', material: materials.containerMetal,
                                surfaceType: 'metal', blocksMovement: true, blocksBullets: true,
                                colorHex: colorHex
                            });
                        }
                    }
                }

                // 橫跨軌道（軌距 24.0 單位）的藍色門式起重機（龍門吊）精準跨騎在貨櫃陣列上方
                const railGauge = 24.0;
                const gantryH = 16.8;
                const gxLeft = cx - 13.6 - railGauge * 0.5;
                const gxRight = cx - 13.6 + railGauge * 0.5;
                const gantryCenterX = (gxLeft + gxRight) * 0.5;

                // 地面鋼軌（24 單位軌距）
                batch.addBox('dark_steel', materials.darkSteel, gxLeft, 0.22, cz, 0.35, 0.16, 68.0);
                batch.addBox('dark_steel', materials.darkSteel, gxRight, 0.22, cz, 0.35, 0.16, 68.0);

                // 龍門吊四根藍色鋼構門腿（精準落在戰術通道邊緣，不與貨櫃穿幫）
                const legZ = [cz - 7.5, cz + 7.5];
                for (let lz = 0; lz < 2; lz++) {
                    this._registerElement({
                        id: 'gantry_leg_l_' + info.gx + '_' + info.gz + '_' + lz, kind: 'gantry_crane_leg',
                        x: gxLeft, z: legZ[lz], width: 0.9, height: gantryH, depth: 0.9, baseY: 0.14,
                        matKey: 'gantry_blue', material: materials.gantryBlue, surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                    });
                    this._registerElement({
                        id: 'gantry_leg_r_' + info.gx + '_' + info.gz + '_' + lz, kind: 'gantry_crane_leg',
                        x: gxRight, z: legZ[lz], width: 0.9, height: gantryH, depth: 0.9, baseY: 0.14,
                        matKey: 'gantry_blue', material: materials.gantryBlue, surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                    });
                }
                // 龍門吊頂部主桁架橫樑與天車維修步道（玩家可登高狙擊）
                this._registerElement({
                    id: 'gantry_bridge_' + info.gx + '_' + info.gz, kind: 'gantry_crane_bridge',
                    x: gantryCenterX, z: cz, width: railGauge + 6.0, height: 1.4, depth: 16.5, baseY: 0.14 + gantryH,
                    matKey: 'gantry_blue', material: materials.gantryBlue, surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                });
                // 吊具小車與懸掛吊具
                batch.addBox('beacon_red', materials.beaconRed, gantryCenterX, 0.14 + gantryH + 1.8, cz, 0.6, 0.6, 0.6);
                batch.addBox('dark_steel', materials.darkSteel, gantryCenterX, 0.14 + gantryH - 2.6, cz, 2.6, 0.6, 12.2);
            } else {
                // 內側重工業廠房區：佔地 60 × 40 單位雙坡屋頂彩鋼廠房（工字鋼立柱、二層鋼格柵維修天橋、標準捲簾大門）
                const wW = 60.0;
                const wD = 40.0;
                const wallH = 10.8; // 3 層模數高
                const baseY = 0.14;

                // 東西側實牆與南北側帶標準捲簾大門牆體
                this._registerElement({ id: 'wh_wall_w_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx - wW * 0.5, z: cz, width: 0.4, height: wallH, depth: wD, baseY: baseY, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });
                this._registerElement({ id: 'wh_wall_e_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx + wW * 0.5, z: cz, width: 0.4, height: wallH, depth: wD, baseY: baseY, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });

                // 南北山牆：左右兩段實牆，中央留出 8.0m 寬 × 4.8m 高工業捲簾大門通道
                this._registerElement({ id: 'wh_wall_nl_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx - 17.0, z: cz - wD * 0.5, width: 26.0, height: wallH, depth: 0.4, baseY: baseY, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });
                this._registerElement({ id: 'wh_wall_nr_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx + 17.0, z: cz - wD * 0.5, width: 26.0, height: wallH, depth: 0.4, baseY: baseY, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });
                this._registerElement({ id: 'wh_wall_nh_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx, z: cz - wD * 0.5, width: 8.0, height: wallH - 4.8, depth: 0.4, baseY: baseY + 4.8, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });

                this._registerElement({ id: 'wh_wall_sl_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx - 17.0, z: cz + wD * 0.5, width: 26.0, height: wallH, depth: 0.4, baseY: baseY, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });
                this._registerElement({ id: 'wh_wall_sr_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx + 17.0, z: cz + wD * 0.5, width: 26.0, height: wallH, depth: 0.4, baseY: baseY, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });
                this._registerElement({ id: 'wh_wall_sh_' + info.gx + '_' + info.gz, kind: 'warehouse_wall', x: cx, z: cz + wD * 0.5, width: 8.0, height: wallH - 4.8, depth: 0.4, baseY: baseY + 4.8, matKey: 'warehouse_steel', material: materials.warehouseSteel, surfaceType: 'metal', blocksMovement: true, blocksBullets: true });

                // 雙坡屋頂（左右兩片 14° 坡屋面）
                const pitchAng = 14.0 * (Math.PI / 180.0);
                const halfSpan = wW * 0.5;
                const slopeW = halfSpan / Math.cos(pitchAng);
                const rise = Math.tan(pitchAng) * halfSpan;
                batch.addBox('warehouse_steel', materials.warehouseSteel, cx - halfSpan * 0.5, baseY + wallH + rise * 0.5, cz, slopeW, 0.35, wD + 1.2, 0, 0);
                batch.addBox('warehouse_steel', materials.warehouseSteel, cx + halfSpan * 0.5, baseY + wallH + rise * 0.5, cz, slopeW, 0.35, wD + 1.2, 0, 0);

                // 內部整齊排列的工字鋼立柱（沿 4.0m 模數軸線）
                for (let px = -20.0; px <= 20.0; px += 10.0) {
                    for (let pz = -12.0; pz <= 12.0; pz += 12.0) {
                        this._registerElement({
                            id: 'wh_hcol_' + info.gx + '_' + info.gz + '_' + px + '_' + pz, kind: 'steel_h_column',
                            x: cx + px, z: cz + pz, width: 0.5, height: wallH, depth: 0.5, baseY: baseY,
                            matKey: 'dark_steel', material: materials.darkSteel, surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                        });
                    }
                }

                // 二層鋼格柵維修天橋（Y = 4.8m，沿北側與東西兩翼連通，附斜梯登橋）
                this._registerElement({
                    id: 'wh_catwalk_n_' + info.gx + '_' + info.gz, kind: 'steel_catwalk',
                    x: cx, z: cz - 14.0, width: 52.0, height: 0.25, depth: 3.2, baseY: baseY + 4.8,
                    matKey: 'dark_steel', material: materials.darkSteel, surfaceType: 'steel', blocksMovement: true, blocksBullets: true
                });
                this._registerElement({
                    id: 'wh_catwalk_stair_' + info.gx + '_' + info.gz, kind: 'steel_catwalk_stair',
                    x: cx - 22.0, z: cz - 6.0, width: 2.2, height: 0.25, depth: Math.hypot(12.0, 4.8),
                    baseY: baseY + 2.4 - 0.12, rotX: -Math.atan2(4.8, 12.0),
                    matKey: 'dark_steel', material: materials.darkSteel, surfaceType: 'steel', blocksMovement: true, blocksBullets: true,
                    ramp: { axis: 'z', start: cz - 12.0, end: cz, startY: baseY + 4.8, endY: baseY }
                });
            }
        }

        // --------------------------------------------------------------------
        // [6a] 市政中心廣場（八角形乾涸噴水池、戰時防爆沙包工事、野戰醫療帳篷、標準化軍事路障）
        // --------------------------------------------------------------------
        _buildCivicCenterPlazaBlock(info, materials, batch) {
            const cx = info.centerX;
            const cz = info.centerZ;
            const baseY = 0.14;

            // 1. 中央八角形乾涸噴水池（外圈矮牆掩體 + 中央基座）
            const basinR = 11.0;
            for (let s = 0; s < 8; s++) {
                const ang = s * (Math.PI / 4);
                const segW = 2 * basinR * Math.tan(Math.PI / 8);
                this._registerElement({
                    id: 'plaza_fountain_rim_' + info.gx + '_' + info.gz + '_' + s, kind: 'fountain_rim',
                    x: cx + Math.sin(ang) * basinR, z: cz + Math.cos(ang) * basinR,
                    width: segW, height: 1.05, depth: 0.9, baseY: baseY, rotY: ang,
                    matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true
                });
            }
            batch.addCylinder('concrete_dark', materials.concreteDark, cx, baseY + 1.2, cz, 2.4, 3.2, 2.4, 8);

            // 2. 四向戰時防爆沙包工事（對稱弧形掩體）
            const sbCoords = [
                [0, -22.0, 0], [0, 22.0, 0], [-22.0, 0, Math.PI * 0.5], [22.0, 0, Math.PI * 0.5]
            ];
            for (let i = 0; i < 4; i++) {
                const sx = cx + sbCoords[i][0];
                const sz = cz + sbCoords[i][1];
                const rot = sbCoords[i][2];
                this._registerElement({
                    id: 'plaza_sandbag_' + info.gx + '_' + info.gz + '_' + i, kind: 'sandbag_bunker',
                    x: sx, z: sz, width: 7.2, height: 1.25, depth: 1.4, baseY: baseY, rotY: rot,
                    matKey: 'sandbag', material: materials.sandbag, surfaceType: 'dirt', blocksMovement: true, blocksBullets: true
                });
            }

            // 3. 臨時野戰醫療帳篷（西北角與東南角，開放式入口可進入掩蔽）
            const tentCoords = [[-22.0, -22.0], [22.0, 22.0]];
            for (let t = 0; t < 2; t++) {
                const tx = cx + tentCoords[t][0];
                const tz = cz + tentCoords[t][1];
                // 帳篷側壁與三角頂棚
                this._registerElement({
                    id: 'plaza_tent_w_' + info.gx + '_' + info.gz + '_' + t, kind: 'medical_tent',
                    x: tx - 4.0, z: tz, width: 0.3, height: 2.8, depth: 10.0, baseY: baseY,
                    matKey: 'tent_olive', material: materials.tentOlive, surfaceType: 'wood', blocksMovement: true, blocksBullets: false
                });
                this._registerElement({
                    id: 'plaza_tent_e_' + info.gx + '_' + info.gz + '_' + t, kind: 'medical_tent',
                    x: tx + 4.0, z: tz, width: 0.3, height: 2.8, depth: 10.0, baseY: baseY,
                    matKey: 'tent_olive', material: materials.tentOlive, surfaceType: 'wood', blocksMovement: true, blocksBullets: false
                });
                batch.addBox('tent_olive', materials.tentOlive, tx, baseY + 3.4, tz, 8.6, 0.3, 10.4);
                // 紅十字醫療標誌
                batch.addBox('beacon_red', materials.beaconRed, tx, baseY + 3.6, tz, 2.2, 0.08, 0.6);
                batch.addBox('beacon_red', materials.beaconRed, tx, baseY + 3.6, tz, 0.6, 0.08, 2.2);
            }

            // 4. 標準化軍事路障（交錯設於東北與西南入口）
            const barrierCoords = [[-18.0, 18.0], [18.0, -18.0]];
            for (let b = 0; b < 2; b++) {
                const bx = cx + barrierCoords[b][0];
                const bz = cz + barrierCoords[b][1];
                this._registerElement({
                    id: 'plaza_roadblock_' + info.gx + '_' + info.gz + '_' + b, kind: 'military_roadblock',
                    x: bx, z: bz, width: 6.0, height: 1.35, depth: 1.2, baseY: baseY, rotY: Math.PI * 0.25,
                    matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true
                });
            }
        }

        // --------------------------------------------------------------------
        // 西側丘陵幾何網格與地下混凝土隧道（與 09_map_terrain_ground.js 完全一致）
        // --------------------------------------------------------------------
        _buildWestPortHillsAndBunkerTunnels(materials, batch) {
            const THREE = global.THREE;
            const wh = this.westHeightmap;

            // 1. 西側丘陵表面幾何網格（X ∈ [-1000, -700], Z ∈ [-1000, +1000]）
            const width = wh.maxX - wh.minX; // 300.0
            const depth = wh.maxZ - wh.minZ; // 2000.0
            const segX = 60;
            const segZ = 250;
            const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
            geo.rotateX(-Math.PI * 0.5);

            const posAttr = geo.attributes.position;
            const centerX = (wh.minX + wh.maxX) * 0.5; // -850.0
            for (let i = 0; i < posAttr.count; i++) {
                const wx = posAttr.getX(i) + centerX;
                const wz = posAttr.getZ(i);
                const wy = wh.sampleHeight(wx, wz);
                // 隧道入口斜坡處下沉避讓，防止地面遮擋斜坡通道
                const tInfo = wh.evaluateTunnel(wx, wz);
                posAttr.setY(i, (tInfo && tInfo.kind === 'portal') ? (tInfo.floorY - 0.15) : wy);
            }
            geo.computeVertexNormals();
            this._disposables.push(geo);

            const hillMesh = new THREE.Mesh(geo, materials.concreteDark);
            hillMesh.name = 'WestCoastalHillsTerrainMesh';
            hillMesh.position.set(centerX, 0.0, 0.0);
            hillMesh.receiveShadow = true;
            hillMesh.castShadow = true;
            this.rootGroup.add(hillMesh);

            // 2. 地下混凝土隧道結構與 AABB 碰撞箱（由 10 號模組獨家註冊碰撞，對齊 09）
            const hw = WEST_TUNNEL_SPEC.innerHalfWidth;    // 3.8
            const wt = WEST_TUNNEL_SPEC.wallThickness;     // 1.2
            const floorY = WEST_TUNNEL_SPEC.floorY;        // -5.6
            const clearH = WEST_TUNNEL_SPEC.clearHeight;   // 4.4
            const rampLen = WEST_TUNNEL_SPEC.rampLength;   // 18.0
            const fullW = (hw + wt) * 2.0;                 // 10.0

            // 東西向三條地下隧道 (Z = -450, 0, +450)
            for (let i = 0; i < WEST_TUNNEL_SPEC.transverseZ.length; i++) {
                const tz = WEST_TUNNEL_SPEC.transverseZ[i];
                const tLen = WEST_TUNNEL_SPEC.transverseMaxX - WEST_TUNNEL_SPEC.transverseMinX; // 240.0
                const tMidX = (WEST_TUNNEL_SPEC.transverseMinX + WEST_TUNNEL_SPEC.transverseMaxX) * 0.5; // -850.0

                // 底板與頂板
                this._registerElement({ id: 'wtun_tx_floor_' + i, kind: 'underground_tunnel', x: tMidX, z: tz, width: tLen, height: 0.6, depth: fullW, baseY: floorY - 0.6, matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true });
                this._registerElement({ id: 'wtun_tx_ceil_' + i, kind: 'underground_tunnel', x: tMidX, z: tz, width: tLen, height: 0.8, depth: fullW, baseY: floorY + clearH, matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true });

                // 南北兩側隧道壁（在 X = -850 主幹道交叉口處留出 7.6m 連通開口）
                const halfArm = (tLen - hw * 2.0) * 0.5;
                for (const xSide of [-1, 1]) {
                    const armX = tMidX + xSide * (hw + halfArm * 0.5);
                    this._registerElement({ id: 'wtun_tx_wn_' + i + '_' + xSide, kind: 'underground_tunnel', x: armX, z: tz - hw - wt * 0.5, width: halfArm, height: clearH, depth: wt, baseY: floorY, matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true });
                    this._registerElement({ id: 'wtun_tx_ws_' + i + '_' + xSide, kind: 'underground_tunnel', x: armX, z: tz + hw + wt * 0.5, width: halfArm, height: clearH, depth: wt, baseY: floorY, matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true });
                }

                // 東西兩端入口斜坡（18m 坡道，由 Y = -5.6 平順升至地表 Y = 0.0）
                const rampAng = Math.atan2(Math.abs(floorY), rampLen);
                const hyp = Math.hypot(rampLen, Math.abs(floorY));
                // 東側出口
                const eastRx = WEST_TUNNEL_SPEC.transverseMaxX + rampLen * 0.5;
                this._registerElement({
                    id: 'wtun_tx_ramp_e_' + i, kind: 'tunnel_portal_ramp',
                    x: eastRx, z: tz, width: hyp, height: 0.4, depth: hw * 2.0,
                    baseY: floorY * 0.5 - 0.2, rotY: 0,
                    matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true,
                    ramp: { axis: 'x', start: WEST_TUNNEL_SPEC.transverseMaxX, end: WEST_TUNNEL_SPEC.transverseMaxX + rampLen, startY: floorY, endY: 0.0 }
                });
                // 西側出口
                const westRx = WEST_TUNNEL_SPEC.transverseMinX - rampLen * 0.5;
                this._registerElement({
                    id: 'wtun_tx_ramp_w_' + i, kind: 'tunnel_portal_ramp',
                    x: westRx, z: tz, width: hyp, height: 0.4, depth: hw * 2.0,
                    baseY: floorY * 0.5 - 0.2, rotY: 0,
                    matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true,
                    ramp: { axis: 'x', start: WEST_TUNNEL_SPEC.transverseMinX - rampLen, end: WEST_TUNNEL_SPEC.transverseMinX, startY: 0.0, endY: floorY }
                });
                void rampAng;
            }

            // 南北向主幹地下隧道 (X = -850, Z ∈ [-480, +480])
            const sLen = WEST_TUNNEL_SPEC.spineMaxZ - WEST_TUNNEL_SPEC.spineMinZ; // 960.0
            const sMidZ = (WEST_TUNNEL_SPEC.spineMinZ + WEST_TUNNEL_SPEC.spineMaxZ) * 0.5; // 0.0
            this._registerElement({ id: 'wtun_sp_floor', kind: 'underground_tunnel', x: WEST_TUNNEL_SPEC.spineX, z: sMidZ, width: fullW, height: 0.6, depth: sLen, baseY: floorY - 0.6, matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true });
            this._registerElement({ id: 'wtun_sp_ceil', kind: 'underground_tunnel', x: WEST_TUNNEL_SPEC.spineX, z: sMidZ, width: fullW, height: 0.8, depth: sLen, baseY: floorY + clearH, matKey: 'concrete_dark', material: materials.concreteDark, blocksMovement: true, blocksBullets: true });

            // 南北兩端主幹入口斜坡
            const nRz = WEST_TUNNEL_SPEC.spineMinZ - rampLen * 0.5;
            this._registerElement({
                id: 'wtun_sp_ramp_n', kind: 'tunnel_portal_ramp',
                x: WEST_TUNNEL_SPEC.spineX, z: nRz, width: hw * 2.0, height: 0.4, depth: rampLen,
                baseY: floorY * 0.5 - 0.2,
                matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true,
                ramp: { axis: 'z', start: WEST_TUNNEL_SPEC.spineMinZ - rampLen, end: WEST_TUNNEL_SPEC.spineMinZ, startY: 0.0, endY: floorY }
            });
            const sRz = WEST_TUNNEL_SPEC.spineMaxZ + rampLen * 0.5;
            this._registerElement({
                id: 'wtun_sp_ramp_s', kind: 'tunnel_portal_ramp',
                x: WEST_TUNNEL_SPEC.spineX, z: sRz, width: hw * 2.0, height: 0.4, depth: rampLen,
                baseY: floorY * 0.5 - 0.2,
                matKey: 'concrete', material: materials.concrete, blocksMovement: true, blocksBullets: true,
                ramp: { axis: 'z', start: WEST_TUNNEL_SPEC.spineMaxZ, end: WEST_TUNNEL_SPEC.spineMaxZ + rampLen, startY: floorY, endY: 0.0 }
            });
        }

        // ====================================================================
        // 10. 保留舊版地圖：經典殘破街道 & 室內射擊靶場（100% 完整相容）
        // ====================================================================

        _buildWarzoneRuinedStreet() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const mat = new THREE.MeshStandardMaterial({
                color: 0x525860, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.88, metalness: 0.08
            });
            this._disposables.push(mat);

            for (let i = 0; i < WARZONE_STREET_BUILDINGS.length; i++) {
                const def = WARZONE_STREET_BUILDINGS[i];
                this._addStructuralBox({
                    id: def.id,
                    kind: def.kind,
                    x: def.x,
                    z: def.z,
                    width: def.width,
                    height: def.height,
                    depth: def.depth,
                    rotY: def.rotationY,
                    material: mat,
                    surfaceType: def.surfaceType || 'concrete',
                    blocksMovement: true,
                    blocksBullets: true
                });
            }
        }

        _buildIndoorRangeStructure() {
            const THREE = global.THREE;
            const hw = RANGE_DIMENSIONS.halfWidth;
            const wh = RANGE_DIMENSIONS.wallHeight;
            const frontZ = RANGE_DIMENSIONS.frontZ;
            const backZ = RANGE_DIMENSIONS.backZ;
            const rangeLength = frontZ - backZ;
            const centerZ = (frontZ + backZ) * 0.5;

            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const wallMat = new THREE.MeshStandardMaterial({ color: 0x565d66, map: wallTex, roughness: 0.78, metalness: 0.22 });
            const foamMat = new THREE.MeshStandardMaterial({ color: 0x262b33, map: foamTex, roughness: 0.92, metalness: 0.06 });
            const boothMat = new THREE.MeshStandardMaterial({ color: 0x353c45, roughness: 0.55, metalness: 0.45 });
            const steelMat = new THREE.MeshStandardMaterial({ color: 0x22272e, roughness: 0.4, metalness: 0.75 });
            const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff2b2b, emissive: 0xff1a1a, emissiveIntensity: 1.5 });
            this._disposables.push(wallMat, foamMat, boothMat, steelMat, beaconMat);

            // 四周結構牆與吸音內襯
            this._addStructuralBox({ id: 'range_wall_n', kind: 'wall', x: 0, z: backZ - 0.5, width: hw * 2 + 2.0, height: wh, depth: 1.0, material: wallMat, surfaceType: 'concrete' });
            this._addStructuralBox({ id: 'range_foam_backstop', kind: 'backstop', x: 0, z: backZ + 0.35, width: hw * 2 - 0.4, height: wh - 0.6, depth: 0.7, material: foamMat, surfaceType: 'wood' });
            this._addStructuralBox({ id: 'range_wall_s', kind: 'wall', x: 0, z: frontZ + 0.5, width: hw * 2 + 2.0, height: wh, depth: 1.0, material: wallMat, surfaceType: 'concrete' });
            this._addStructuralBox({ id: 'range_wall_w', kind: 'wall', x: -hw - 0.5, z: centerZ, width: 1.0, height: wh, depth: rangeLength, material: wallMat, surfaceType: 'concrete' });
            this._addStructuralBox({ id: 'range_wall_e', kind: 'wall', x: hw + 0.5, z: centerZ, width: 1.0, height: wh, depth: rangeLength, material: wallMat, surfaceType: 'concrete' });
            this._addStructuralBox({ id: 'range_ceiling', kind: 'ceiling', x: 0, z: centerZ, width: hw * 2 + 2.0, height: 0.6, depth: rangeLength + 2.0, yOffset: wh, material: wallMat, surfaceType: 'concrete', blocksMovement: false });

            // 射擊位防彈隔間與射擊桌台
            const dividerX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < dividerX.length; i++) {
                this._addStructuralBox({ id: 'range_booth_div_' + i, kind: 'booth_divider', x: dividerX[i], z: 8.2, width: 0.24, height: 2.35, depth: 2.6, material: boothMat, surfaceType: 'steel' });
            }
            for (let l = 0; l < SHOOTING_LANES_X.length; l++) {
                this._addStructuralBox({ id: 'range_booth_desk_' + l, kind: 'shooting_desk', x: SHOOTING_LANES_X[l], z: 7.3, width: 4.1, height: 0.95, depth: 0.85, material: boothMat, surfaceType: 'steel' });
            }

            // 防跳彈頂棚檔板與安全警示紅燈
            const baffleZList = [-36.0, -25.0, -14.0, -3.0];
            for (let b = 0; b < baffleZList.length; b++) {
                this._addStructuralBox({ id: 'range_baffle_' + b, kind: 'baffle', x: 0, z: baffleZList[b], width: hw * 2 - 1.2, height: 0.14, depth: 1.35, yOffset: wh - 1.25, rotX: -0.34, material: steelMat, surfaceType: 'steel', blocksMovement: false });
            }
            const beaconPos = [-8.5, 0.0, 8.5];
            const bGeo = new THREE.BoxGeometry(0.28, 0.12, 0.08);
            this._disposables.push(bGeo);
            for (let r = 0; r < beaconPos.length; r++) {
                const bm = new THREE.Mesh(bGeo, beaconMat);
                bm.position.set(beaconPos[r], 4.9, backZ + 0.68);
                this.rootGroup.add(bm);
            }
        }

        // ====================================================================
        // 11. 物理碰撞箱註冊、空間查詢與出生點 API（與 09 及 AI 模組對齊）
        // ====================================================================

        _registerColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') return;

            if (typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this.buildings.length; i++) {
                const b = this.buildings[i];
                if (!b.blocksMovement && !b.blocksBullets) continue;

                const colId = 'bldg_' + b.id;
                this.physics.addBoxCollider({
                    id: colId,
                    minX: b.aabb.minX,
                    maxX: b.aabb.maxX,
                    minY: b.aabb.minY,
                    maxY: b.aabb.maxY,
                    minZ: b.aabb.minZ,
                    maxZ: b.aabb.maxZ,
                    surfaceType: b.surfaceType,
                    blocksMovement: b.blocksMovement,
                    blocksBullets: b.blocksBullets,
                    isDynamic: false,
                    userData: { buildingId: b.id, kind: b.kind, ramp: b.ramp || null }
                });
                this.registeredColliderIds.push(colId);
            }
        }

        getBuildings() {
            return this.buildings;
        }

        queryCollidersNear(x, z, radius) {
            const r = radius > 0 ? radius : 10.0;
            return this.spatialGrid.queryAABB(x - r, z - r, x + r, z + r);
        }

        raycast(origin, direction, maxDistance) {
            return this.spatialGrid.raycast(origin, direction, maxDistance);
        }

        getShootingLanes() {
            return SHOOTING_LANES_X.map((lx, idx) => ({
                laneIndex: idx,
                x: lx,
                z: 8.2,
                y: this._getGroundHeight(lx, 8.2)
            }));
        }

        getPlayerSpawnPoint() {
            if (this.currentMapId === 'firing_range') {
                return { x: 0.0, y: this._getGroundHeight(0.0, 10.2), z: 10.2 };
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return { x: 0.0, y: this._getGroundHeight(0.0, 18.0), z: 18.0 };
            }
            // 中央【蒼穹通訊塔與環形金融中心】南側中庭入口廣場（避開環形商場牆體，直視雙子塔）
            return { x: 0.0, y: 0.16, z: 86.0 };
        }

        getEnemySpawnCandidates() {
            if (this.currentMapId === 'firing_range') {
                return this.getShootingLanes().map((l) => ({
                    x: clamp(l.x, -9.5, 9.5),
                    y: this._getGroundHeight(l.x, -22.0),
                    z: -22.0
                }));
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                const pts = [
                    { x: -6.2, z: -24.0 }, { x: 0.0, z: -26.0 }, { x: 6.2, z: -24.0 },
                    { x: -7.5, z: -12.0 }, { x: 7.5, z: -12.0 },
                    { x: -5.5, z: 4.0 }, { x: 5.5, z: 4.0 }, { x: 0.0, z: -18.0 }
                ];
                return pts.map((pt) => ({ x: pt.x, y: this._getGroundHeight(pt.x, pt.z), z: pt.z }));
            }

            // 涵蓋七大都市分區、高空連廊、高架橋與西側地下隧道的戰術部署點
            const urbanSpawns = [
                // 0. 中央地標【蒼穹通訊塔與環形金融中心】
                { x: -48.0, y: 0.45, z: -24.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 48.0,  y: 0.45, z: -24.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0,   y: 4.05, z: -52.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0,   y: 54.45, z: 0.0,  sector: DISTRICT_TYPES.CORE_LANDMARK },
                // 1. 摩天商業金融區
                { x: -200.0, y: 0.04, z: -100.0, sector: DISTRICT_TYPES.FINANCIAL_CBD },
                { x: 200.0,  y: 0.04, z: -100.0, sector: DISTRICT_TYPES.FINANCIAL_CBD },
                { x: -200.0, y: 0.04, z: 200.0,  sector: DISTRICT_TYPES.FINANCIAL_CBD },
                { x: 200.0,  y: 0.04, z: 200.0,  sector: DISTRICT_TYPES.FINANCIAL_CBD },
                // 2. 高密度商住混合區（十字內巷）
                { x: 450.0,  y: 0.18, z: 250.0,  sector: DISTRICT_TYPES.MIXED_COMMERCIAL },
                { x: 650.0,  y: 0.18, z: 350.0,  sector: DISTRICT_TYPES.MIXED_COMMERCIAL },
                { x: 250.0,  y: 0.18, z: 650.0,  sector: DISTRICT_TYPES.MIXED_COMMERCIAL },
                // 3. 現代科技園區與退台式公寓
                { x: -150.0, y: 0.16, z: -650.0, sector: DISTRICT_TYPES.TECH_TERRACED },
                { x: 150.0,  y: 0.16, z: -650.0, sector: DISTRICT_TYPES.TECH_TERRACED },
                // 4. 臨海自動化貨櫃港口、龍門吊天橋與地下混凝土隧道（對齊 09）
                { x: -750.0, y: 0.16, z: -150.0, sector: DISTRICT_TYPES.CONTAINER_PORT },
                { x: -763.6, y: 18.4, z: -150.0, sector: DISTRICT_TYPES.CONTAINER_PORT },
                { x: -850.0, y: -5.55, z: 0.0,   sector: 'west_underground_tunnel' },
                // 5. 都市高架橋快速路（y = 10.8m）
                { x: -500.0, y: 10.85, z: -150.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                { x: 500.0,  y: 10.85, z: -150.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                // 6. 市政中心廣場
                { x: 0.0,    y: 0.16, z: -250.0, sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: 0.0,    y: 0.16, z: 250.0,  sector: DISTRICT_TYPES.CIVIC_PLAZA }
            ];

            return urbanSpawns.map((pt) => ({
                x: pt.x,
                y: pt.y !== undefined ? pt.y : this._getGroundHeight(pt.x, pt.z),
                z: pt.z,
                sector: pt.sector
            }));
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];
            this.spatialGrid.clear();

            for (let i = 0; i < this._disposables.length; i++) {
                const d = this._disposables[i];
                if (d && typeof d.dispose === 'function') d.dispose();
            }
            this._disposables = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }

            this.rootGroup = null;
            this.buildings = [];
            this._blockRegistry = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') this._unsubscribers[i]();
            }
            this._unsubscribers = [];
            this.clear();
            this.initialized = false;
        }
    }

    const mapBuildingsInstance = new MapBuildings();

    const moduleExport = {
        MapBuildingsClass: MapBuildings,
        instance: mapBuildingsInstance,
        ARCHITECT_CONSTRAINTS: ARCHITECT_CONSTRAINTS,
        BATTLEFIELD_BOUNDS: BATTLEFIELD_BOUNDS,
        WEST_TUNNEL_SPEC: WEST_TUNNEL_SPEC,
        DISTRICT_TYPES: DISTRICT_TYPES,
        CONTAINER_SPECS: CONTAINER_SPECS,
        CONTAINER_PALETTE: CONTAINER_PALETTE,
        WARZONE_STREET_BUILDINGS: WARZONE_STREET_BUILDINGS,
        RANGE_DIMENSIONS: RANGE_DIMENSIONS,
        SHOOTING_LANES_X: SHOOTING_LANES_X
    };

    TacticalWarfare.MapBuildings = mapBuildingsInstance;
    TacticalWarfare.registerModule('10_map_buildings', moduleExport);
})(window);
