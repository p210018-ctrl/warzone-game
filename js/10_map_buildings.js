/**
 * ============================================================================
 * 10_map_buildings.js
 * 多地圖建築與程式化幾何陣列都市戰場系統（2000 × 2000 固定座標系 / 400 街區）
 * ============================================================================
 * 1. 室內射擊靶場（firing_range）—— 100% 完整保留原有結構、靶道、防彈隔間與碰撞
 * 2. 經典殘破街道（warzone_ruined_street_legacy）—— 100% 完整保留相容資料與建構函式
 * 3. 程式化幾何陣列都市戰場（2000 × 2000，X ∈ [-1000, +1000], Z ∈ [-1000, +1000]，20 × 20 網格共 400 個 100 × 100 區塊）：
 *    - 四大建築工程級約束：
 *      (1) 4.0 單位結構模數網格（100×100 扣除 12m 雙向馬路與 4m 人行道 → 68×68 = 17×17 結構格，0.4m 外牆 + 0.6×0.6m 轉角柱）
 *      (2) 重力與承重合法性（階梯退縮 100% 內縮，懸挑必有斜撐或立柱落地）
 *      (3) 8×8（2×2 結構格）垂直貫通核心筒（雙跑剪刀梯 0.2m 階高 × 0.3m 階深銜接 3.6m 層高 ＋ 電梯井）
 *      (4) 標準化 4.0×3.6 立面單元（門洞 1.2×2.2 貼地、窗戶離地 1.0m 寬 2.4×高 1.8m）
 *    - 七大核心分區與地標：
 *      [0] 中央 2×2 核心地標【蒼穹通訊塔與環形金融中心】（外徑 144 / 內徑 64 八邊形中庭 + 16 斜向桁架 + 180m 雙子塔 + 54/108/151.2m 三層空中連廊）
 *      [1] 摩天商業金融區（L型/工字型/十字型/切角矩形，22~38 層，停機坪/HVAC/女兒牆）
 *      [2] 高密度商住混合區（8m 十字柏油內巷四等分，挑高 4.2m 商鋪 + 1.2m 外挑陽台 + 屋頂高差 ≤ 3.6m）
 *      [3] 現代科技園區與退台式公寓（每 3 層內縮 4m 露天戰術露台 + 下沉中庭 + 15° 車庫坡道）
 *      [4] 臨海自動化貨櫃港口與工業倉儲區（ISO 40呎 12.0×2.4×2.6 貨櫃陣列 + 3.2m 通道 + 24m 軌距藍色龍門吊 + 60×40 鋼構倉庫 + 西側地下隧道網）
 *      [5] 都市高架橋與立體交通樞紐網（X=±500, Z=±500 雙向四車道高架 y=10.8m，橋寬 16m，每 32m 中央 T 型橋墩，每 300m 上下匝道）
 *      [6] 市政中心廣場（八角乾涸噴水池/沙包工事/野戰醫療帳篷/軍事路障）與邊界 14.4m 預製混凝土防爆隔離牆＋瞭望哨塔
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

    // 建築工程級硬性約束常數（Architect Constraints）
    const ARCHITECT_CONSTRAINTS = Object.freeze({
        blockSize: 100.0,         // 單一街區尺寸 100 × 100
        gridCount: 20,            // 20 × 20 = 400 個區塊
        roadWidth: 12.0,          // 四周外圍雙向馬路總寬 12.0（每側 6.0）
        sidewalkWidth: 4.0,       // 人行道寬 4.0
        buildableSize: 68.0,      // 100 - 12 - 2*4 = 68.0 × 68.0 可建地
        moduleSize: 4.0,          // 4.0 單位結構軸線網格
        structuralCells: 17,      // 68 / 4.0 = 17 × 17 結構格
        wallThickness: 0.4,       // 外牆統一厚度 0.4
        columnSize: 0.6,          // 轉角鋼筋混凝土承重柱 0.6 × 0.6
        floorHeight: 3.6,         // 標準層高 3.6
        shopFloorHeight: 4.2,     // 商住區底層臨街商鋪挑高 4.2
        coreCells: 2,             // 核心筒 2×2 結構格（8.0 × 8.0 單位）
        stairStepRise: 0.2,       // 雙跑剪刀式樓梯階高 0.2（18 階 = 3.6）
        stairStepRun: 0.3,        // 雙跑剪刀式樓梯階深 0.3
        doorWidth: 1.2,           // 標準門洞寬 1.2
        doorHeight: 2.2,          // 標準門洞高 2.2
        windowSillY: 1.0,         // 標準窗戶離地 1.0
        windowWidth: 2.4,         // 標準窗戶寬 2.4
        windowHeight: 1.8,        // 標準窗戶高 1.8
        parapetHeight: 1.2,       // 屋頂混凝土女兒牆高 1.2
        glassRailHeight: 1.1,     // 露台鋼化玻璃護欄高 1.1
        viaductHeight: 10.8,      // 都市高架橋面高 10.8（3 層模數）
        viaductWidth: 16.0,       // 高架橋面寬 16.0
        viaductPierSpacing: 32.0, // 每 32 單位（8 模數）中央 T 型橋墩
        viaductRampSpacing: 300.0,// 每 300 單位上下匝道與人行天橋
        perimeterWallHeight: 14.4 // 外圍隔離牆高 14.4（4 層模數）
    });

    // 2000 × 2000 固定座標系定義（X ∈ [-1000, +1000], Z ∈ [-1000, +1000]）
    const BATTLEFIELD_BOUNDS = Object.freeze({
        size: 2000,
        halfSize: 1000,
        minX: -1000,
        maxX: 1000,
        minZ: -1000,
        maxZ: 1000,
        spatialCellSize: 50,
        westZone: Object.freeze({ minX: -1000, maxX: -400 }),
        centralZone: Object.freeze({ minX: -400, maxX: 400 }),
        eastZone: Object.freeze({ minX: 400, maxX: 1000 })
    });

    // 七大都市分區代碼
    const DISTRICT_TYPES = Object.freeze({
        CORE_LANDMARK: 'core_skyline_landmark',         // 0. 中央 2×2 蒼穹通訊塔與環形金融中心
        FINANCIAL_CBD: 'skyscraper_financial_cbd',      // 1. 摩天商業金融區（~60 區塊）
        MIXED_COMMERCIAL: 'high_density_mixed_use',     // 2. 高密度商住混合區（~110 區塊）
        TECH_TERRACED: 'modern_tech_terraced_park',     // 3. 現代科技園區與退台式公寓（~80 區塊）
        CONTAINER_PORT: 'coastal_container_port',       // 4. 臨海自動化貨櫃港口與工業倉儲區（~70 區塊）
        VIADUCT_CORRIDOR: 'urban_viaduct_corridor',     // 5. 都市高架橋與立體交通樞紐網（線性 40 區塊）
        CIVIC_PLAZA: 'civic_center_plaza'               // 6. 市政中心廣場與邊界節點
    });

    // ISO 標準貨櫃規格庫（核心採用真實 ISO 40呎 12.0 × 2.4 × 2.6 單位）
    const CONTAINER_SPECS = Object.freeze([
        { id: '40ft_iso', width: 2.4, height: 2.6, depth: 12.0 },
        { id: '20ft_iso', width: 2.4, height: 2.6, depth: 6.0 },
        { id: '40ft_hc',  width: 2.4, height: 2.9, depth: 12.0 }
    ]);

    // 冷峻工業戰區貨櫃色票（低飽和海運塗裝）
    const CONTAINER_PALETTE = Object.freeze([
        0x264b6e, // 海運深藍
        0x7c3928, // 氧化銹紅
        0x3f4e42, // 軍用橄欖綠
        0x363f48, // 工業鋼鐵灰
        0x87672e, // 貨運赭黃
        0x29595c  // 遠洋集裝箱青
    ]);

    // 保留原有現代殘破街道戰場配置表（向後相容）
    const WARZONE_STREET_BUILDINGS = Object.freeze([
        {
            id: 'ruin_west_front_block',
            kind: 'ruined_building',
            x: -13.5,
            z: 14.0,
            width: 8.5,
            height: 6.8,
            depth: 10.5,
            rotationY: 0.04,
            color: 0x4c5157,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_west_mid_wall',
            kind: 'broken_wall',
            x: -11.2,
            z: 0.5,
            width: 2.2,
            height: 3.1,
            depth: 8.4,
            rotationY: -0.05,
            color: 0x565c63,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_west_north_tower',
            kind: 'ruined_building',
            x: -14.5,
            z: -16.5,
            width: 9.2,
            height: 8.2,
            depth: 11.0,
            rotationY: -0.03,
            color: 0x43484e,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_front_block',
            kind: 'ruined_building',
            x: 13.5,
            z: 13.0,
            width: 8.5,
            height: 7.4,
            depth: 10.0,
            rotationY: -0.04,
            color: 0x484d53,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_mid_bunker',
            kind: 'ruined_building',
            x: 12.6,
            z: -1.5,
            width: 6.8,
            height: 4.3,
            depth: 7.8,
            rotationY: 0.06,
            color: 0x525860,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_north_block',
            kind: 'ruined_building',
            x: 14.2,
            z: -17.5,
            width: 9.0,
            height: 6.5,
            depth: 10.5,
            rotationY: 0.03,
            color: 0x454a50,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'street_barrier_south',
            kind: 'barricade',
            x: -2.6,
            z: 9.5,
            width: 4.2,
            height: 1.25,
            depth: 1.15,
            rotationY: 0.14,
            color: 0x5d636b,
            surfaceType: 'concrete',
            hasRebar: false,
            damagedTop: true
        },
        {
            id: 'street_barrier_center_east',
            kind: 'barricade',
            x: 4.4,
            z: -2.0,
            width: 4.6,
            height: 1.3,
            depth: 1.2,
            rotationY: -0.22,
            color: 0x535961,
            surfaceType: 'concrete',
            hasRebar: false,
            damagedTop: true
        }
    ]);

    // ========================================================================
    // 2. 確定性數學與 AABB 幾何工具函式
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

    function hash2D(ix, iz) {
        const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
        return n - Math.floor(n);
    }

    function computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX) {
        const cy = Math.abs(Math.cos(rotY || 0));
        const sy = Math.abs(Math.sin(rotY || 0));
        const cx = Math.abs(Math.cos(rotX || 0));
        const sx = Math.abs(Math.sin(rotX || 0));

        const effD = depth * cx + height * sx;
        const effH = height * cx + depth * sx;
        const halfW = (width * cy + effD * sy) * 0.5;
        const halfD = (width * sy + effD * cy) * 0.5;

        return {
            minX: x - halfW,
            maxX: x + halfW,
            minY: baseY,
            maxY: baseY + effH,
            minZ: z - halfD,
            maxZ: z + halfD
        };
    }

    // ========================================================================
    // 3. 程式動態 PBR 材質貼圖工廠（混凝土噪點、生鏽金屬波紋、瀝青路面標線、幕牆百葉）
    // ========================================================================

    function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isSRGB, disposables) {
        const tex = new THREE.CanvasTexture(canvas);
        if (isSRGB && THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX || 1, repeatY || 1);
        tex.anisotropy = 4;
        if (disposables) {
            disposables.push(tex);
        }
        return tex;
    }

    function createConcretePBRTextures(THREE, disposables, repeatX, repeatY) {
        if (!THREE || typeof document === 'undefined') return { map: null, bumpMap: null };
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        if (!dCtx || !bCtx) return { map: null, bumpMap: null };

        dCtx.fillStyle = '#737a82';
        dCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, size, size);

        // 混凝土骨料噪點
        for (let i = 0; i < 2600; i++) {
            const x = (i * 73 + 19) % size;
            const y = (i * 137 + 31) % size;
            const sz = (i % 3) + 1;
            const light = i % 2 === 0;
            dCtx.fillStyle = light ? 'rgba(195,204,214,0.12)' : 'rgba(32,36,42,0.18)';
            dCtx.fillRect(x, y, sz, sz);
            bCtx.fillStyle = light ? 'rgba(215,215,215,0.22)' : 'rgba(55,55,55,0.25)';
            bCtx.fillRect(x, y, sz, sz);
        }

        // 預製混凝土模板接縫與螺栓孔
        dCtx.strokeStyle = 'rgba(28, 32, 38, 0.42)';
        dCtx.lineWidth = 2;
        bCtx.strokeStyle = 'rgba(24, 24, 24, 0.65)';
        bCtx.lineWidth = 2;
        const step = size / 4;
        for (let g = 0; g <= 4; g++) {
            const p = g * step;
            dCtx.beginPath(); dCtx.moveTo(0, p); dCtx.lineTo(size, p); dCtx.stroke();
            dCtx.beginPath(); dCtx.moveTo(p, 0); dCtx.lineTo(p, size); dCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(0, p); bCtx.lineTo(size, p); bCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, size); bCtx.stroke();
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, repeatX || 2, repeatY || 2, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, repeatX || 2, repeatY || 2, false, disposables)
        };
    }

    function createCorrugatedRustMetalPBRTextures(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return { map: null, bumpMap: null };
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        if (!dCtx || !bCtx) return { map: null, bumpMap: null };

        for (let x = 0; x < size; x++) {
            const wave = Math.sin((x / size) * Math.PI * 32) * 0.5 + 0.5;
            const shade = Math.round(115 + wave * 95);
            dCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
            dCtx.fillRect(x, 0, 1, size);

            const bVal = Math.round(65 + wave * 175);
            bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
            bCtx.fillRect(x, 0, 1, size);
        }

        // 工業生鏽斑駁與風化流痕
        for (let i = 0; i < 480; i++) {
            const rx = (i * 89 + 11) % size;
            const ry = (i * 151 + 29) % size;
            const rw = 2 + (i % 7);
            const rh = 3 + (i % 15);
            dCtx.fillStyle = i % 3 === 0 ? 'rgba(116, 56, 30, 0.24)' : 'rgba(54, 42, 34, 0.18)';
            dCtx.fillRect(rx, ry, rw, rh);
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, 2, 1, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, 2, 1, false, disposables)
        };
    }

    function createAsphaltRoadPBRTextures(THREE, disposables, repeatX, repeatY) {
        if (!THREE || typeof document === 'undefined') return { map: null, bumpMap: null };
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        if (!dCtx || !bCtx) return { map: null, bumpMap: null };

        dCtx.fillStyle = '#242930';
        dCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#787878';
        bCtx.fillRect(0, 0, size, size);

        for (let i = 0; i < 3200; i++) {
            const x = (i * 67 + 13) % size;
            const y = (i * 113 + 7) % size;
            dCtx.fillStyle = i % 2 === 0 ? 'rgba(95,104,116,0.16)' : 'rgba(14,16,20,0.28)';
            dCtx.fillRect(x, y, 2, 2);
            bCtx.fillStyle = i % 2 === 0 ? 'rgba(165,165,165,0.24)' : 'rgba(55,55,55,0.24)';
            bCtx.fillRect(x, y, 2, 2);
        }

        // 雙向四車道標線（兩側白實線 + 中央雙黃實線 + 車道虛線）
        dCtx.fillStyle = 'rgba(222, 228, 236, 0.78)';
        dCtx.fillRect(10, 0, 5, size);
        dCtx.fillRect(size - 15, 0, 5, size);

        dCtx.fillStyle = 'rgba(218, 174, 58, 0.85)';
        dCtx.fillRect(size * 0.5 - 4, 0, 3, size);
        dCtx.fillRect(size * 0.5 + 1, 0, 3, size);

        dCtx.fillStyle = 'rgba(215, 222, 232, 0.65)';
        for (let y = 10; y < size; y += 64) {
            dCtx.fillRect(size * 0.25 - 1, y, 3, 34);
            dCtx.fillRect(size * 0.75 - 1, y, 3, 34);
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, repeatX || 1, repeatY || 10, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, repeatX || 1, repeatY || 10, false, disposables)
        };
    }

    function createCurtainWallFacadeTexture(THREE, disposables, variant) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        if (variant === 'louver') {
            // 灰白鋁板豎向百葉幕牆
            ctx.fillStyle = '#8b95a1';
            ctx.fillRect(0, 0, size, size);
            for (let x = 0; x < size; x += 16) {
                ctx.fillStyle = (x / 16) % 2 === 0 ? '#a8b2be' : '#5f6873';
                ctx.fillRect(x, 0, 10, size);
                ctx.fillStyle = '#1d2733';
                ctx.fillRect(x + 10, 0, 6, size);
            }
            ctx.fillStyle = '#48505a';
            ctx.fillRect(0, 0, size, 28);
            ctx.fillRect(0, size - 28, size, 28);
        } else if (variant === 'exoskeleton') {
            // 外露黑色鋼結構框架幕牆
            ctx.fillStyle = '#253547';
            ctx.fillRect(0, 0, size, size);
            ctx.strokeStyle = '#14181e';
            ctx.lineWidth = 14;
            ctx.strokeRect(7, 7, size - 14, size - 14);
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.lineTo(size, size);
            ctx.moveTo(size, 0); ctx.lineTo(0, size);
            ctx.stroke();
        } else {
            // 深藍反射玻璃幕牆（預設）
            ctx.fillStyle = '#1b3149';
            ctx.fillRect(0, 0, size, size);
            const grad = ctx.createLinearGradient(0, 0, size, size);
            grad.addColorStop(0, 'rgba(92, 145, 196, 0.28)');
            grad.addColorStop(0.5, 'rgba(36, 72, 112, 0.10)');
            grad.addColorStop(1, 'rgba(120, 172, 220, 0.24)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, size, size);

            ctx.strokeStyle = '#2c3540';
            ctx.lineWidth = 8;
            ctx.strokeRect(4, 4, size - 8, size - 8);
            ctx.beginPath();
            ctx.moveTo(size * 0.5, 0); ctx.lineTo(size * 0.5, size);
            ctx.moveTo(0, size * 0.35); ctx.lineTo(size, size * 0.35);
            ctx.stroke();
        }

        return finalizeCanvasTexture(THREE, canvas, 1, 1, true, disposables);
    }

    function createAcousticFoamTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#26292e';
        ctx.fillRect(0, 0, size, size);

        const cells = 8;
        const cellSize = size / cells;
        for (let gy = 0; gy < cells; gy++) {
            for (let gx = 0; gx < cells; gx++) {
                const x0 = gx * cellSize;
                const y0 = gy * cellSize;
                const grad = ctx.createRadialGradient(
                    x0 + cellSize * 0.42,
                    y0 + cellSize * 0.42,
                    2,
                    x0 + cellSize * 0.5,
                    y0 + cellSize * 0.5,
                    cellSize * 0.72
                );
                grad.addColorStop(0, '#4f555e');
                grad.addColorStop(0.65, '#32363d');
                grad.addColorStop(1, '#1a1c20');
                ctx.fillStyle = grad;
                ctx.fillRect(x0 + 1, y0 + 1, cellSize - 2, cellSize - 2);
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(4, 2);
        disposables.push(tex);
        return tex;
    }

    function createIndustrialWallTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#2c3138';
        ctx.fillRect(0, 0, size, size);

        ctx.strokeStyle = 'rgba(15, 17, 20, 0.75)';
        ctx.lineWidth = 3;
        const step = size / 4;
        for (let i = 0; i <= 4; i++) {
            ctx.beginPath();
            ctx.moveTo(0, i * step);
            ctx.lineTo(size, i * step);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(i * step, 0);
            ctx.lineTo(i * step, size);
            ctx.stroke();
        }

        for (let i = 0; i < 650; i++) {
            const x = (i * 83) % size;
            const y = (i * 137) % size;
            ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.08)';
            ctx.fillRect(x, y, 3, 3);
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 2);
        disposables.push(tex);
        return tex;
    }

    function createRuinedConcreteTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#474c52';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 950; i++) {
            const x = (i * 71) % size;
            const y = (i * 113) % size;
            const w = 4 + (i % 14);
            const h = 4 + ((i * 3) % 14);
            ctx.fillStyle = i % 3 === 0 ? 'rgba(98, 104, 112, 0.14)' : 'rgba(24, 27, 31, 0.18)';
            ctx.fillRect(x, y, w, h);
        }

        ctx.strokeStyle = 'rgba(18, 20, 23, 0.72)';
        ctx.lineWidth = 2;
        for (let c = 0; c < 14; c++) {
            let cx = (c * 97) % size;
            let cy = (c * 61) % size;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            for (let s = 0; s < 6; s++) {
                cx += ((c + s) % 2 === 0 ? 18 : -14);
                cy += 22;
                ctx.lineTo(cx, cy);
            }
            ctx.stroke();
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2, 2);
        disposables.push(tex);
        return tex;
    }

    // ========================================================================
    // 4. 西側海岸丘陵與對稱地下混凝土隧道網高度場（與 09 / 37 模組完全對齊）
    // ========================================================================

    class WestHillHeightmap {
        constructor() {
            this.minX = -1000;
            this.maxX = -700;
            this.minZ = -1000;
            this.maxZ = 1000;
            this.cols = 61;  // 5 單位解析度
            this.rows = 401; // 5 單位解析度
            this.stepX = (this.maxX - this.minX) / (this.cols - 1);
            this.stepZ = (this.maxZ - this.minZ) / (this.rows - 1);
            this.heights = new Float32Array(this.cols * this.rows);

            // 西側臨海工業區對稱地下混凝土掩體隧道網（3 條東西向隧道 ＋ 1 條南北向主幹隧道）
            this.tunnelZLines = [-450, 0, 450];
            this.tunnelSpineX = -850;
            this.portalEastX = -730;
            this.portalWestX = -970;
            this.tunnelFloorY = -5.6;
            this.tunnelCeilingY = -1.2;

            this._bake();
        }

        _computeRawElevation(x, z) {
            if (x >= -710) return 0;
            // 港口碼頭鋪裝區塊（偶數列區塊）保持平坦，奇數列區塊與高地掩體區生成低多邊形硬表面丘陵
            const gz = Math.floor((z + 1000) / 100);
            const isPortWharfBlock = (gz % 2 === 0) && x > -880;
            if (isPortWharfBlock) return 0;

            const edgeBlend = smoothstep(-710, -760, x) * (1 - smoothstep(-955, -990, x));
            const ridge1 = Math.sin(x * 0.018 + 0.4) * Math.cos(z * 0.012) * 3.8;
            const ridge2 = Math.cos(x * 0.008 + z * 0.009) * 3.2;
            let h = (4.2 + ridge1 + ridge2) * edgeBlend;
            if (h < 0) h = 0;

            // 地下隧道入口斜坡區削平
            for (let i = 0; i < this.tunnelZLines.length; i++) {
                const tz = this.tunnelZLines[i];
                const dz = Math.abs(z - tz);
                if (dz < 11.5 && ((x >= -742 && x <= -710) || (x >= -990 && x <= -958))) {
                    h *= smoothstep(7.5, 11.5, dz);
                }
                if (dz < 16 && x < -738 && x > -962) {
                    h = Math.max(h, 3.0 + (1 - smoothstep(7, 16, dz)) * 3.2);
                }
            }

            const dxSpine = Math.abs(x - this.tunnelSpineX);
            if (dxSpine < 16 && Math.abs(z) < 510) {
                h = Math.max(h, 2.8 + (1 - smoothstep(7, 16, dxSpine)) * 3.0);
            }

            return clamp(h, 0, 12.0);
        }

        _bake() {
            for (let r = 0; r < this.rows; r++) {
                const z = this.minZ + r * this.stepZ;
                for (let c = 0; c < this.cols; c++) {
                    const x = this.minX + c * this.stepX;
                    this.heights[r * this.cols + c] = this._computeRawElevation(x, z);
                }
            }
        }

        sampleHeight(x, z) {
            if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) {
                return 0;
            }
            const fx = (x - this.minX) / this.stepX;
            const fz = (z - this.minZ) / this.stepZ;
            const c0 = clamp(Math.floor(fx), 0, this.cols - 2);
            const r0 = clamp(Math.floor(fz), 0, this.rows - 2);
            const tx = fx - c0;
            const tz = fz - r0;

            const idx00 = r0 * this.cols + c0;
            const h00 = this.heights[idx00];
            const h10 = this.heights[idx00 + 1];
            const h01 = this.heights[idx00 + this.cols];
            const h11 = this.heights[idx00 + this.cols + 1];

            return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
        }
    }

    // ========================================================================
    // 5. 2D 空間雜湊網格（Spatial Hash Grid）與純 JS 射線檢測（Raycasting）
    // ========================================================================

    class SpatialColliderGrid {
        constructor(minX, minZ, maxX, maxZ, cellSize) {
            this.minX = minX;
            this.minZ = minZ;
            this.maxX = maxX;
            this.maxZ = maxZ;
            this.cellSize = cellSize || 50;
            this.cols = Math.ceil((maxX - minX) / this.cellSize);
            this.rows = Math.ceil((maxZ - minZ) / this.cellSize);
            this.cells = new Array(this.cols * this.rows);
            this.allColliders = [];
            this._queryStamp = 1;
        }

        clear() {
            for (let i = 0; i < this.cells.length; i++) {
                this.cells[i] = null;
            }
            this.allColliders = [];
            this._queryStamp = 1;
        }

        _toCol(x) {
            return clamp(Math.floor((x - this.minX) / this.cellSize), 0, this.cols - 1);
        }

        _toRow(z) {
            return clamp(Math.floor((z - this.minZ) / this.cellSize), 0, this.rows - 1);
        }

        insert(entry) {
            if (!entry || !entry.aabb) return;
            entry._stamp = 0;
            this.allColliders.push(entry);

            const c0 = this._toCol(entry.aabb.minX);
            const c1 = this._toCol(entry.aabb.maxX);
            const r0 = this._toRow(entry.aabb.minZ);
            const r1 = this._toRow(entry.aabb.maxZ);

            for (let r = r0; r <= r1; r++) {
                const rowOffset = r * this.cols;
                for (let c = c0; c <= c1; c++) {
                    const idx = rowOffset + c;
                    if (!this.cells[idx]) {
                        this.cells[idx] = [];
                    }
                    this.cells[idx].push(entry);
                }
            }
        }

        queryAABB(minX, minZ, maxX, maxZ) {
            const stamp = ++this._queryStamp;
            const results = [];
            const c0 = this._toCol(minX);
            const c1 = this._toCol(maxX);
            const r0 = this._toRow(minZ);
            const r1 = this._toRow(maxZ);

            for (let r = r0; r <= r1; r++) {
                const rowOffset = r * this.cols;
                for (let c = c0; c <= c1; c++) {
                    const bucket = this.cells[rowOffset + c];
                    if (!bucket) continue;
                    for (let i = 0; i < bucket.length; i++) {
                        const item = bucket[i];
                        if (item._stamp === stamp) continue;
                        item._stamp = stamp;
                        const b = item.aabb;
                        if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
                            results.push(item);
                        }
                    }
                }
            }
            return results;
        }

        raycast(origin, direction, maxDistance) {
            const ox = origin.x;
            const oy = origin.y;
            const oz = origin.z;
            const dx = direction.x;
            const dy = direction.y;
            const dz = direction.z;
            const maxDist = maxDistance > 0 ? maxDistance : 1000;

            const endX = ox + dx * maxDist;
            const endZ = oz + dz * maxDist;
            const candidates = this.queryAABB(
                Math.min(ox, endX) - 1,
                Math.min(oz, endZ) - 1,
                Math.max(ox, endX) + 1,
                Math.max(oz, endZ) + 1
            );

            const invDx = Math.abs(dx) > 1e-8 ? 1 / dx : (dx >= 0 ? 1e8 : -1e8);
            const invDy = Math.abs(dy) > 1e-8 ? 1 / dy : (dy >= 0 ? 1e8 : -1e8);
            const invDz = Math.abs(dz) > 1e-8 ? 1 / dz : (dz >= 0 ? 1e8 : -1e8);

            let bestT = maxDist;
            let bestHit = null;

            for (let i = 0; i < candidates.length; i++) {
                const item = candidates[i];
                if (!item.blocksBullets) continue;
                const box = item.aabb;

                const t1 = (box.minX - ox) * invDx;
                const t2 = (box.maxX - ox) * invDx;
                const t3 = (box.minY - oy) * invDy;
                const t4 = (box.maxY - oy) * invDy;
                const t5 = (box.minZ - oz) * invDz;
                const t6 = (box.maxZ - oz) * invDz;

                const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
                const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));

                if (tmax < 0 || tmin > tmax || tmin < 0 || tmin >= bestT) {
                    continue;
                }

                bestT = tmin;
                let nx = 0, ny = 0, nz = 0;
                if (tmin === t1) nx = -1;
                else if (tmin === t2) nx = 1;
                else if (tmin === t3) ny = -1;
                else if (tmin === t4) ny = 1;
                else if (tmin === t5) nz = -1;
                else if (tmin === t6) nz = 1;

                bestHit = {
                    hit: true,
                    distance: tmin,
                    point: {
                        x: ox + dx * tmin,
                        y: oy + dy * tmin,
                        z: oz + dz * tmin
                    },
                    normal: { x: nx, y: ny, z: nz },
                    buildingId: item.id,
                    kind: item.kind,
                    surfaceType: item.surfaceType || 'concrete'
                };
            }

            return bestHit;
        }
    }

    // ========================================================================
    // 6. InstancedMesh 幾何批次收集器（讓 400 個街區以極低 DrawCall 維持高幀率）
    // ========================================================================

    class InstanceBatchCollector {
        constructor() {
            this.buckets = new Map();
            this._dummy = null;
        }

        add(bucketKey, geoFactory, material, x, y, z, sx, sy, sz, rotY, rotX, colorHex) {
            let bucket = this.buckets.get(bucketKey);
            if (!bucket) {
                bucket = {
                    key: bucketKey,
                    geoFactory: geoFactory,
                    material: material,
                    transforms: [],
                    colors: []
                };
                this.buckets.set(bucketKey, bucket);
            }
            bucket.transforms.push({
                x: x,
                y: y,
                z: z,
                sx: sx !== undefined ? sx : 1,
                sy: sy !== undefined ? sy : 1,
                sz: sz !== undefined ? sz : 1,
                rotY: rotY || 0,
                rotX: rotX || 0
            });
            if (colorHex !== undefined && colorHex !== null) {
                bucket.colors.push(colorHex);
            } else {
                bucket.colors.push(null);
            }
        }

        flushToGroup(THREE, parentGroup, disposables) {
            if (!THREE || !parentGroup) return;
            const dummy = new THREE.Object3D();
            const tmpColor = new THREE.Color();

            this.buckets.forEach((bucket) => {
                const count = bucket.transforms.length;
                if (count === 0) return;

                const geo = bucket.geoFactory(THREE);
                if (disposables) disposables.push(geo);

                const instMesh = new THREE.InstancedMesh(geo, bucket.material, count);
                instMesh.name = 'InstancedBatch_' + bucket.key;
                instMesh.castShadow = true;
                instMesh.receiveShadow = true;

                let hasCustomColors = false;
                for (let i = 0; i < count; i++) {
                    const t = bucket.transforms[i];
                    dummy.position.set(t.x, t.y, t.z);
                    dummy.rotation.set(t.rotX, t.rotY, 0);
                    dummy.scale.set(t.sx, t.sy, t.sz);
                    dummy.updateMatrix();
                    instMesh.setMatrixAt(i, dummy.matrix);

                    if (bucket.colors[i] !== null) {
                        tmpColor.setHex(bucket.colors[i]);
                        instMesh.setColorAt(i, tmpColor);
                        hasCustomColors = true;
                    }
                }

                instMesh.instanceMatrix.needsUpdate = true;
                if (hasCustomColors && instMesh.instanceColor) {
                    instMesh.instanceColor.needsUpdate = true;
                }
                parentGroup.add(instMesh);
            });

            this.buckets.clear();
        }
    }

    // ========================================================================
    // 7. 20 × 20 街區分區規劃器（400 個 100 × 100 區塊，嚴格對齊座標軸）
    // ========================================================================

    function resolveBlockDistrict(gx, gz) {
        // 0. 全圖唯一核心地標：中央 2 × 2 區塊（gx ∈ {9, 10}, gz ∈ {9, 10} → X ∈ [-100, +100], Z ∈ [-100, +100]）
        if ((gx === 9 || gx === 10) && (gz === 9 || gz === 10)) {
            return DISTRICT_TYPES.CORE_LANDMARK;
        }

        // 6. 市政中心廣場節點（主幹道 X=0, ±500 與 Z=0, ±500 交匯節點及中軸廣場，共約 16 處大型節點廣場）
        const isMajorX = (gx === 4 || gx === 5 || gx === 9 || gx === 10 || gx === 14 || gx === 15);
        const isMajorZ = (gz === 4 || gz === 5 || gz === 9 || gz === 10 || gz === 14 || gz === 15);
        if ((gx === 9 || gx === 10) && (gz === 7 || gz === 12)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((gz === 9 || gz === 10) && (gx === 7 || gx === 12)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((gx === 5 || gx === 14) && (gz === 5 || gz === 14)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((gx === 4 || gx === 15) && (gz === 9 || gz === 10)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }

        // 4. 臨海自動化貨櫃港口與工業倉儲區（西側 Grid：gx ∈ [0..3]，80 個區塊扣除廣場約 74 區塊）
        if (gx <= 3) {
            return DISTRICT_TYPES.CONTAINER_PORT;
        }

        // 1. 摩天商業金融區（中央地標四周 Grid：gx ∈ [6..13], gz ∈ [6..13]，扣除核心 2×2 與廣場約 56~60 區塊）
        if (gx >= 6 && gx <= 13 && gz >= 6 && gz <= 13) {
            return DISTRICT_TYPES.FINANCIAL_CBD;
        }

        // 3. 現代科技園區與退台式公寓（北側 Grid：gz ∈ [0..5], gx ∈ [4..19]，扣除廣場約 84 區塊）
        if (gz <= 5) {
            return DISTRICT_TYPES.TECH_TERRACED;
        }

        // 2. 高密度商住混合區（東側與南側剩餘 Grid，約 110+ 區塊）
        return DISTRICT_TYPES.MIXED_COMMERCIAL;
    }

    // ========================================================================
    // 8. MapBuildings 核心類別
    // ========================================================================

    class MapBuildings {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;
            this.currentMapId = 'procedural_industrial_battlefield';

            this.rootGroup = null;
            this.buildings = [];
            this.registeredColliderIds = [];
            this._disposables = [];
            this._unsubscribers = [];
            this._blockRegistry = [];

            // 2000 × 2000 戰場專用子系統
            this.westHeightmap = new WestHillHeightmap();
            this.spatialGrid = new SpatialColliderGrid(
                BATTLEFIELD_BOUNDS.minX - 50,
                BATTLEFIELD_BOUNDS.minZ - 50,
                BATTLEFIELD_BOUNDS.maxX + 50,
                BATTLEFIELD_BOUNDS.maxZ + 50,
                BATTLEFIELD_BOUNDS.spatialCellSize
            );
            this._savedSceneFog = undefined;
            this._hasAppliedFog = false;
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') {
                return optsMapId;
            }
            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (isRange || stateMap === 'firing_range') {
                    return 'firing_range';
                }
                if (stateMap && typeof stateMap === 'string') {
                    return stateMap;
                }
            }
            return 'procedural_industrial_battlefield';
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('10_map_buildings.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.textureFactory = opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('10_map_buildings.js 找不到有效的 Three.js Scene');
            }

            this._buildCurrentMap();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        setMap(mapId) {
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;
            this.currentMapId = nextId;
            this._buildCurrentMap();
            return this;
        }

        _buildCurrentMap() {
            const THREE = global.THREE;
            this.clear();

            this.rootGroup = new THREE.Group();
            if (this.currentMapId === 'firing_range') {
                this.rootGroup.name = 'IndoorShootingRangeBuildings';
                this.scene.add(this.rootGroup);
                this._buildIndoorRangeStructure();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this.rootGroup.name = 'WarzoneRuinedStreetBuildings';
                this.scene.add(this.rootGroup);
                this._buildWarzoneRuinedStreet();
            } else {
                this.rootGroup.name = 'ProceduralGeometricArrayBattlefield_2000x2000';
                this.scene.add(this.rootGroup);
                this._buildProceduralIndustrialBattlefield();
            }

            this._registerColliders();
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

        _getGroundHeight(x, z) {
            if (this.currentMapId !== 'firing_range' && this.currentMapId !== 'warzone_ruined_street_legacy') {
                if (x <= -700 && x >= -1000 && z >= -1000 && z <= 1000) {
                    return this.westHeightmap.sampleHeight(x, z);
                }
            }
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                return this.terrain.getHeightAt(x, z);
            }
            if (this.physics && typeof this.physics.getGroundHeightAt === 'function') {
                return this.physics.getGroundHeightAt(x, z, 0);
            }
            return 0;
        }

        getHeightAt(x, z) {
            return this._getGroundHeight(x, z);
        }

        /**
         * 查詢含建築樓板、貨櫃頂、高架橋面、空中連廊、龍門吊狙擊平台、雙跑剪刀梯與地下隧道的可行走表面高度
         */
        getWalkableSurfaceHeightAt(x, z, currentY) {
            const baseGroundY = this._getGroundHeight(x, z);
            const refY = typeof currentY === 'number' ? currentY : baseGroundY;
            let bestY = baseGroundY;

            // 若位於西側地下混凝土隧道區間（y < -1.0）
            if (refY < -1.0 && x < -715 && x > -985) {
                bestY = this.westHeightmap.tunnelFloorY;
            }

            const nearby = this.spatialGrid.queryAABB(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
            for (let i = 0; i < nearby.length; i++) {
                const item = nearby[i];
                if (!item.blocksMovement) continue;
                const b = item.aabb;
                if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;

                let surfaceY = b.maxY;
                if (item.ramp) {
                    const r = item.ramp;
                    const t = r.axis === 'x'
                        ? clamp((x - r.minCoord) / Math.max(1e-5, r.maxCoord - r.minCoord), 0, 1)
                        : clamp((z - r.minCoord) / Math.max(1e-5, r.maxCoord - r.minCoord), 0, 1);
                    surfaceY = lerp(r.startY, r.endY, t);
                }

                // 僅採納位於腳下或可跨步高度（+0.65m）以內的支撐面
                if (surfaceY <= refY + 0.65 && surfaceY > bestY) {
                    bestY = surfaceY;
                }
            }

            return bestY;
        }

        /**
         * 查詢指定座標所屬的 100 × 100 都市街區資訊
         */
        getBlockInfoAt(x, z) {
            const gx = clamp(Math.floor((x - BATTLEFIELD_BOUNDS.minX) / ARCHITECT_CONSTRAINTS.blockSize), 0, 19);
            const gz = clamp(Math.floor((z - BATTLEFIELD_BOUNDS.minZ) / ARCHITECT_CONSTRAINTS.blockSize), 0, 19);
            return this._blockRegistry[gz * 20 + gx] || null;
        }

        getDistrictAt(x, z) {
            const info = this.getBlockInfoAt(x, z);
            return info ? info.district : DISTRICT_TYPES.FINANCIAL_CBD;
        }

        _registerLogicalCollider(cfg) {
            const x = cfg.x || 0;
            const z = cfg.z || 0;
            const width = cfg.width || 1;
            const height = cfg.height || 1;
            const depth = cfg.depth || 1;
            const rotY = cfg.rotY || 0;
            const rotX = cfg.rotX || 0;
            const baseY = cfg.baseY !== undefined ? cfg.baseY : (this._getGroundHeight(x, z) + (cfg.yOffset || 0));

            const aabb = cfg.aabb || computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX);
            const entry = {
                id: cfg.id || ('col_' + this.buildings.length),
                kind: cfg.kind || 'structure',
                position: { x: x, y: baseY, z: z },
                height: height,
                surfaceType: cfg.surfaceType || 'concrete',
                blocksMovement: cfg.blocksMovement !== undefined ? Boolean(cfg.blocksMovement) : true,
                blocksBullets: cfg.blocksBullets !== undefined ? Boolean(cfg.blocksBullets) : true,
                aabb: aabb,
                ramp: cfg.ramp || null,
                group: cfg.group || null
            };

            this.buildings.push(entry);
            if (entry.blocksMovement || entry.blocksBullets) {
                this.spatialGrid.insert(entry);
            }
            return entry;
        }

        _addStructuralBox(opts) {
            const THREE = global.THREE;
            const cfg = opts || {};
            const x = cfg.x || 0;
            const z = cfg.z || 0;
            const width = cfg.width || 1;
            const height = cfg.height || 1;
            const depth = cfg.depth || 1;
            const rotX = cfg.rotX || 0;
            const rotY = cfg.rotY || 0;
            const yOffset = cfg.yOffset || 0;
            const blocksMovement = cfg.blocksMovement !== undefined ? Boolean(cfg.blocksMovement) : true;
            const blocksBullets = cfg.blocksBullets !== undefined ? Boolean(cfg.blocksBullets) : true;

            const groundY = cfg.useAbsoluteY ? 0 : this._getGroundHeight(x, z);
            const baseY = groundY + yOffset;

            const geo = new THREE.BoxGeometry(width, height, depth);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, cfg.material);
            mesh.name = cfg.id || 'StructuralPart';
            mesh.position.set(x, baseY + height * 0.5, z);
            mesh.rotation.set(rotX, rotY, 0);
            mesh.castShadow = cfg.castShadow !== undefined ? Boolean(cfg.castShadow) : true;
            mesh.receiveShadow = cfg.receiveShadow !== undefined ? Boolean(cfg.receiveShadow) : true;
            this.rootGroup.add(mesh);

            const aabb = computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX);

            const entry = {
                id: cfg.id || ('part_' + this.buildings.length),
                kind: cfg.kind || 'structure',
                position: { x: x, y: baseY, z: z },
                height: height,
                surfaceType: cfg.surfaceType || 'steel',
                blocksMovement: blocksMovement,
                blocksBullets: blocksBullets,
                aabb: aabb,
                ramp: cfg.ramp || null,
                group: mesh
            };

            this.buildings.push(entry);
            if (blocksMovement || blocksBullets) {
                this.spatialGrid.insert(entry);
            }

            return mesh;
        }

        /**
         * 建立可順暢步行的雙跑剪刀梯 / 匝道斜坡（支援批次渲染或獨立 Mesh）
         */
        _addWalkableRampStairs(cfg, batchCollector) {
            const steps = Math.max(4, cfg.steps || 18);
            const startX = cfg.startX;
            const endX = cfg.endX;
            const startZ = cfg.startZ;
            const endZ = cfg.endZ;
            const startY = cfg.startY;
            const endY = cfg.endY;
            const width = cfg.width || 1.8;
            const alongX = Math.abs(endX - startX) >= Math.abs(endZ - startZ);

            const totalSpan = alongX ? Math.abs(endX - startX) : Math.abs(endZ - startZ);
            const stepLen = (totalSpan / steps) + 0.06;
            const totalRise = endY - startY;

            const rampMeta = {
                axis: alongX ? 'x' : 'z',
                minCoord: alongX ? Math.min(startX, endX) : Math.min(startZ, endZ),
                maxCoord: alongX ? Math.max(startX, endX) : Math.max(startZ, endZ),
                startY: alongX ? (startX < endX ? startY : endY) : (startZ < endZ ? startY : endY),
                endY: alongX ? (startX < endX ? endY : startY) : (startZ < endZ ? endY : startY)
            };

            for (let s = 0; s < steps; s++) {
                const t0 = s / steps;
                const t1 = (s + 1) / steps;
                const tMid = (t0 + t1) * 0.5;
                const cx = lerp(startX, endX, tMid);
                const cz = lerp(startZ, endZ, tMid);
                const topY = lerp(startY, endY, t1);
                const slabThick = Math.max(0.28, Math.abs(totalRise / steps) + 0.14);
                const baseY = topY - slabThick;
                const w = alongX ? stepLen : width;
                const d = alongX ? width : stepLen;

                if (batchCollector && cfg.batchKey) {
                    batchCollector.add(
                        cfg.batchKey,
                        (THREE) => new THREE.BoxGeometry(1, 1, 1),
                        cfg.material,
                        cx,
                        baseY + slabThick * 0.5,
                        cz,
                        w,
                        slabThick,
                        d,
                        0,
                        0,
                        cfg.colorHex
                    );
                    this._registerLogicalCollider({
                        id: (cfg.id || 'ramp') + '_step_' + s,
                        kind: 'ramp_step',
                        x: cx,
                        z: cz,
                        width: w,
                        height: slabThick,
                        depth: d,
                        baseY: baseY,
                        surfaceType: cfg.surfaceType || 'concrete',
                        blocksMovement: true,
                        blocksBullets: true,
                        ramp: rampMeta
                    });
                } else {
                    this._addStructuralBox({
                        id: (cfg.id || 'ramp') + '_step_' + s,
                        kind: 'ramp_step',
                        x: cx,
                        z: cz,
                        width: w,
                        height: slabThick,
                        depth: d,
                        yOffset: baseY,
                        useAbsoluteY: true,
                        material: cfg.material,
                        surfaceType: cfg.surfaceType || 'concrete',
                        blocksMovement: true,
                        blocksBullets: true,
                        ramp: rampMeta
                    });
                }
            }
        }

        // ====================================================================
        // 9. 2000 × 2000 程式化幾何陣列都市戰場主建構器
        // ====================================================================

        _setupBattlefieldAtmosphere() {
            const THREE = global.THREE;
            if (!this.scene) return;

            if (!this._hasAppliedFog) {
                this._savedSceneFog = this.scene.fog;
                this._hasAppliedFog = true;
            }
            this.scene.fog = new THREE.FogExp2(0x1c242d, 0.00125);

            let existingDirLight = null;
            this.scene.traverse((obj) => {
                if (obj && obj.isDirectionalLight && !obj.userData.isBattlefieldLight) {
                    existingDirLight = obj;
                }
            });

            if (existingDirLight) {
                existingDirLight.color.setHex(0xdce6f2);
                existingDirLight.intensity = Math.max(existingDirLight.intensity || 1.2, 1.5);
                existingDirLight.castShadow = true;
                if (existingDirLight.shadow && existingDirLight.shadow.camera) {
                    const sc = existingDirLight.shadow.camera;
                    sc.left = -220;
                    sc.right = 220;
                    sc.top = 220;
                    sc.bottom = -220;
                    sc.near = 1;
                    sc.far = 750;
                    sc.updateProjectionMatrix();
                }
            } else {
                const dirLight = new THREE.DirectionalLight(0xdbe6f4, 1.55);
                dirLight.name = 'BattlefieldIndustrialSunLight';
                dirLight.userData.isBattlefieldLight = true;
                dirLight.position.set(180, 260, 140);
                dirLight.castShadow = true;
                dirLight.shadow.mapSize.width = 2048;
                dirLight.shadow.mapSize.height = 2048;
                dirLight.shadow.camera.left = -220;
                dirLight.shadow.camera.right = 220;
                dirLight.shadow.camera.top = 220;
                dirLight.shadow.camera.bottom = -220;
                dirLight.shadow.camera.near = 10;
                dirLight.shadow.camera.far = 750;
                dirLight.shadow.bias = -0.0005;
                this.rootGroup.add(dirLight);

                const hemiLight = new THREE.HemisphereLight(0x94adc7, 0x282f37, 0.74);
                hemiLight.name = 'BattlefieldColdHemisphereLight';
                hemiLight.userData.isBattlefieldLight = true;
                this.rootGroup.add(hemiLight);
            }
        }

        _buildProceduralIndustrialBattlefield() {
            const THREE = global.THREE;
            this.buildings = [];
            this._blockRegistry = new Array(400);
            this.spatialGrid.clear();

            this._setupBattlefieldAtmosphere();

            const concretePBR = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const rustMetalPBR = createCorrugatedRustMetalPBRTextures(THREE, this._disposables);
            const asphaltPBR = createAsphaltRoadPBRTextures(THREE, this._disposables, 1, 16);
            const glassCurtainTex = createCurtainWallFacadeTexture(THREE, this._disposables, 'glass');
            const louverCurtainTex = createCurtainWallFacadeTexture(THREE, this._disposables, 'louver');
            const exoCurtainTex = createCurtainWallFacadeTexture(THREE, this._disposables, 'exoskeleton');

            const materials = {
                concrete: new THREE.MeshStandardMaterial({
                    color: 0x6f7780,
                    map: concretePBR.map,
                    bumpMap: concretePBR.bumpMap,
                    bumpScale: 0.06,
                    roughness: 0.85,
                    metalness: 0.08
                }),
                darkConcrete: new THREE.MeshStandardMaterial({
                    color: 0x454c54,
                    map: concretePBR.map,
                    bumpMap: concretePBR.bumpMap,
                    bumpScale: 0.08,
                    roughness: 0.88,
                    metalness: 0.12
                }),
                lightArchitectural: new THREE.MeshStandardMaterial({
                    color: 0x8e97a2,
                    map: concretePBR.map,
                    roughness: 0.72,
                    metalness: 0.14
                }),
                steelDark: new THREE.MeshStandardMaterial({
                    color: 0x252b32,
                    roughness: 0.42,
                    metalness: 0.82
                }),
                gantryBlue: new THREE.MeshStandardMaterial({
                    color: 0x1d5285,
                    roughness: 0.44,
                    metalness: 0.74
                }),
                hazardYellow: new THREE.MeshStandardMaterial({
                    color: 0xc29224,
                    roughness: 0.48,
                    metalness: 0.45
                }),
                containerMetal: new THREE.MeshStandardMaterial({
                    color: 0xffffff,
                    map: rustMetalPBR.map,
                    bumpMap: rustMetalPBR.bumpMap,
                    bumpScale: 0.09,
                    roughness: 0.62,
                    metalness: 0.56
                }),
                warehouseMetal: new THREE.MeshStandardMaterial({
                    color: 0x4b5c6b,
                    map: rustMetalPBR.map,
                    bumpMap: rustMetalPBR.bumpMap,
                    bumpScale: 0.07,
                    roughness: 0.58,
                    metalness: 0.62
                }),
                asphalt: new THREE.MeshStandardMaterial({
                    color: 0x323840,
                    map: asphaltPBR.map,
                    bumpMap: asphaltPBR.bumpMap,
                    bumpScale: 0.04,
                    roughness: 0.92,
                    metalness: 0.05
                }),
                curtainGlass: new THREE.MeshStandardMaterial({
                    color: 0x49749c,
                    map: glassCurtainTex,
                    roughness: 0.18,
                    metalness: 0.78
                }),
                curtainLouver: new THREE.MeshStandardMaterial({
                    color: 0xa2acb8,
                    map: louverCurtainTex,
                    roughness: 0.36,
                    metalness: 0.68
                }),
                curtainExo: new THREE.MeshStandardMaterial({
                    color: 0x56687a,
                    map: exoCurtainTex,
                    roughness: 0.32,
                    metalness: 0.76
                }),
                windowGlass: new THREE.MeshPhysicalMaterial({
                    color: 0x76a6c4,
                    transparent: true,
                    opacity: 0.42,
                    roughness: 0.12,
                    metalness: 0.15,
                    depthWrite: false
                }),
                sandbag: new THREE.MeshStandardMaterial({
                    color: 0x86785c,
                    roughness: 0.94,
                    metalness: 0.04
                }),
                tentCanvas: new THREE.MeshStandardMaterial({
                    color: 0x4a5748,
                    roughness: 0.88,
                    metalness: 0.06
                }),
                greenery: new THREE.MeshStandardMaterial({
                    color: 0x354d38,
                    roughness: 0.90,
                    metalness: 0.04
                }),
                beaconRed: new THREE.MeshBasicMaterial({
                    color: 0xff2832
                })
            };

            Object.keys(materials).forEach((k) => {
                this._disposables.push(materials[k]);
            });

            const batch = new InstanceBatchCollector();

            // A. 建立城市基礎道路網格（每 100 單位一條 12m 雙向道路 + 4m 人行道）與海岸地坪
            this._buildUrbanRoadAndSidewalkGrid(materials, batch);

            // B. 建立 2000 × 2000 邊界 14.4m 預製混凝土防爆隔離牆與鋼結構瞭望哨塔
            this._buildCityPerimeterDefense(materials, batch);

            // C. 建立全圖唯一核心地標：【蒼穹通訊塔與環形金融中心】（中央 2 × 2 區塊：X ∈ [-100,+100], Z ∈ [-100,+100]）
            this._buildCoreSkylineLandmark(materials, batch);

            // D. 建立都市高架橋與立體交通樞紐網（X = ±500, Z = ±500，高度 10.8m，每 32m T型橋墩，每 300m 匝道）
            this._buildUrbanViaductNetwork(materials, batch);

            // E. 遍歷 20 × 20 = 400 個 100 × 100 區塊，依分區與四大建築工程約束生成街區建築與港口設施
            for (let gz = 0; gz < 20; gz++) {
                for (let gx = 0; gx < 20; gx++) {
                    const blockMinX = BATTLEFIELD_BOUNDS.minX + gx * 100;
                    const blockMinZ = BATTLEFIELD_BOUNDS.minZ + gz * 100;
                    const cx = blockMinX + 50;
                    const cz = blockMinZ + 50;
                    const district = resolveBlockDistrict(gx, gz);

                    const info = {
                        gx: gx,
                        gz: gz,
                        minX: blockMinX,
                        maxX: blockMinX + 100,
                        minZ: blockMinZ,
                        maxZ: blockMinZ + 100,
                        cx: cx,
                        cz: cz,
                        district: district
                    };
                    this._blockRegistry[gz * 20 + gx] = info;

                    if (district === DISTRICT_TYPES.CORE_LANDMARK) {
                        continue; // 已由中央 2×2 核心地標建構
                    } else if (district === DISTRICT_TYPES.CIVIC_PLAZA) {
                        this._buildCivicCenterPlazaBlock(info, materials, batch);
                    } else if (district === DISTRICT_TYPES.FINANCIAL_CBD) {
                        this._buildFinancialCbdBlock(info, materials, batch);
                    } else if (district === DISTRICT_TYPES.TECH_TERRACED) {
                        this._buildTechTerracedBlock(info, materials, batch);
                    } else if (district === DISTRICT_TYPES.CONTAINER_PORT) {
                        this._buildContainerPortBlock(info, materials, batch);
                    } else {
                        this._buildMixedCommercialBlock(info, materials, batch);
                    }
                }
            }

            // F. 西側海岸丘陵與對稱地下混凝土掩體隧道網（無縫串聯港口區與地下作戰動線）
            this._buildWestPortHillsAndBunkerTunnels(materials, batch);

            // G. 將所有收集的標準化建築構件、貨櫃、立面單元、欄杆與橋墩一次合批為 InstancedMesh
            batch.flushToGroup(THREE, this.rootGroup, this._disposables);
        }

        // ====================================================================
        // A. 城市道路網與人行道基礎層
        // ====================================================================

        _buildUrbanRoadAndSidewalkGrid(materials, batch) {
            const THREE = global.THREE;
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);

            // 沿 21 條 100 單位軸線鋪設 12.0 單位寬雙向瀝青主路（路面高度 y = 0.02）
            for (let i = 0; i <= 20; i++) {
                const coord = -1000 + i * 100;
                const roadW = (i === 0 || i === 20) ? 8.0 : 12.0;

                // 南北向道路
                const nsRoad = new THREE.Mesh(new THREE.BoxGeometry(roadW, 0.04, 2000), materials.asphalt);
                nsRoad.position.set(coord, 0.02, 0);
                nsRoad.receiveShadow = true;
                this._disposables.push(nsRoad.geometry);
                this.rootGroup.add(nsRoad);

                // 東西向道路（分段避開南北路口重疊閃爍）
                for (let seg = 0; seg < 20; seg++) {
                    const segZ = -950 + seg * 100;
                    const ewRoad = new THREE.Mesh(new THREE.BoxGeometry(88, 0.04, roadW), materials.asphalt);
                    ewRoad.position.set(coord, 0.02, segZ);
                    ewRoad.receiveShadow = true;
                    this._disposables.push(ewRoad.geometry);
                    this.rootGroup.add(ewRoad);
                }
            }

            // 每個 100 × 100 街區鋪設 76 × 76 人行道基座（含 4.0m 人行道 + 68 × 68 可建地，高度 y = 0.14）
            for (let gz = 0; gz < 20; gz++) {
                for (let gx = 0; gx < 20; gx++) {
                    // 跳過中央 2×2 下沉玻璃中庭核心區
                    if ((gx === 9 || gx === 10) && (gz === 9 || gz === 10)) continue;
                    // 跳過西側丘陵區塊
                    if (gx <= 2 && gz % 2 === 1) continue;

                    const cx = -950 + gx * 100;
                    const cz = -950 + gz * 100;
                    batch.add('sidewalk_plinth', unitBox, materials.concrete, cx, 0.07, cz, 76.0, 0.14, 76.0, 0, 0);
                }
            }
        }

        // ====================================================================
        // B. 城市隔離外牆（14.4m 預製混凝土防爆牆 ＋ 鋼結構瞭望哨塔）
        // ====================================================================

        _buildCityPerimeterDefense(materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const wallH = ARCHITECT_CONSTRAINTS.perimeterWallHeight; // 14.4
            const wallThick = 1.6;

            // 四面邊界實體隔離牆（X = ±1000, Z = ±1000）
            const edges = [
                { id: 'perim_north', x: 0, z: -1000, w: 2002, d: wallThick },
                { id: 'perim_south', x: 0, z: 1000,  w: 2002, d: wallThick },
                { id: 'perim_west',  x: -1000, z: 0, w: wallThick, d: 2002 },
                { id: 'perim_east',  x: 1000, z: 0,  w: wallThick, d: 2002 }
            ];

            for (let i = 0; i < edges.length; i++) {
                const e = edges[i];
                this._addStructuralBox({
                    id: e.id,
                    kind: 'perimeter_wall',
                    x: e.x,
                    z: e.z,
                    width: e.w,
                    height: wallH,
                    depth: e.d,
                    yOffset: 0,
                    useAbsoluteY: true,
                    material: materials.darkConcrete,
                    surfaceType: 'concrete'
                });
            }

            // 每 20 單位配置預製防爆扶壁柱，每 200 單位配置鋼結構瞭望哨塔
            for (let c = -1000; c <= 1000; c += 20) {
                const isTower = Math.abs(c) % 200 === 0;
                const pW = isTower ? 6.0 : 1.2;
                const pH = isTower ? 19.2 : wallH + 0.6;

                batch.add('perim_buttress', unitBox, materials.concrete, c, pH * 0.5, -999.0, pW, pH, 2.4, 0, 0);
                batch.add('perim_buttress', unitBox, materials.concrete, c, pH * 0.5, 999.0, pW, pH, 2.4, 0, 0);
                batch.add('perim_buttress', unitBox, materials.concrete, -999.0, pH * 0.5, c, 2.4, pH, pW, 0, 0);
                batch.add('perim_buttress', unitBox, materials.concrete, 999.0, pH * 0.5, c, 2.4, pH, pW, 0, 0);

                if (isTower) {
                    // 瞭望哨塔頂部鋼架觀察艙與警示紅燈
                    batch.add('watchtower_cab', unitBox, materials.steelDark, c, 20.6, -997.5, 6.8, 2.6, 6.8, 0, 0);
                    batch.add('watchtower_cab', unitBox, materials.steelDark, c, 20.6, 997.5, 6.8, 2.6, 6.8, 0, 0);
                    batch.add('watchtower_cab', unitBox, materials.steelDark, -997.5, 20.6, c, 6.8, 2.6, 6.8, 0, 0);
                    batch.add('watchtower_cab', unitBox, materials.steelDark, 997.5, 20.6, c, 6.8, 2.6, 6.8, 0, 0);
                }
            }
        }

        // ====================================================================
        // 0. 全圖唯一核心地標：【蒼穹通訊塔與環形金融中心】（中央 2 × 2 區塊：200 × 200）
        // ====================================================================

        _buildCoreSkylineLandmark(materials, batch) {
            const THREE = global.THREE;
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);

            // 1. 正八邊形下沉式玻璃中庭商場（外徑 144 → 外半徑 72，內徑 64 → 內半徑 32，高 3 層 = 10.8 單位）
            const outerR = 72.0;
            const innerR = 32.0;
            const floorH = 3.6;
            const floors = 3;

            // 環形商場三層樓板（y = 0.0, 3.6, 7.2, 10.8 屋頂環廊）
            for (let f = 0; f <= floors; f++) {
                const slabY = f * floorH;
                const slabThick = 0.45;
                // 用 8 段正八邊形環形弧段精準拼合無縫環廊（每段 45°）
                for (let seg = 0; seg < 8; seg++) {
                    const ang = (seg * Math.PI) / 4;
                    const midR = (outerR + innerR) * 0.5; // 52.0
                    const ringDepth = outerR - innerR;    // 40.0
                    const segWidth = 2 * midR * Math.tan(Math.PI / 8) + 2.4;

                    const sx = Math.sin(ang) * midR;
                    const sz = Math.cos(ang) * midR;

                    const mesh = new THREE.Mesh(
                        new THREE.BoxGeometry(segWidth, slabThick, ringDepth),
                        f === floors ? materials.concrete : materials.lightArchitectural
                    );
                    mesh.position.set(sx, slabY + slabThick * 0.5, sz);
                    mesh.rotation.y = ang;
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    this._disposables.push(mesh.geometry);
                    this.rootGroup.add(mesh);

                    // 註冊可步行樓板碰撞（覆蓋各扇區環形走廊）
                    const aabb = computeRotatedAABB(sx, slabY, sz, segWidth * 0.92, slabThick, ringDepth * 0.92, ang, 0);
                    this._registerLogicalCollider({
                        id: 'landmark_atrium_slab_f' + f + '_s' + seg,
                        kind: 'landmark_floor',
                        x: sx,
                        z: sz,
                        width: segWidth * 0.92,
                        height: slabThick,
                        depth: ringDepth * 0.92,
                        baseY: slabY,
                        aabb: aabb,
                        surfaceType: 'concrete'
                    });

                    // 內圈中庭臨空安全玻璃護欄（高 1.1m）
                    const inRailX = Math.sin(ang) * (innerR + 0.6);
                    const inRailZ = Math.cos(ang) * (innerR + 0.6);
                    const railW = 2 * innerR * Math.tan(Math.PI / 8);
                    batch.add('landmark_glass_rail', unitBox, materials.windowGlass, inRailX, slabY + 1.0, inRailZ, railW, 1.1, 0.25, ang, 0);

                    // 外圈三層玻璃帷幕（保留南北東西四向 12m 寬大門入口）
                    if (f < floors && !(f === 0 && seg % 2 === 0)) {
                        const outX = Math.sin(ang) * (outerR - 0.4);
                        const outZ = Math.cos(ang) * (outerR - 0.4);
                        const outW = 2 * outerR * Math.tan(Math.PI / 8);
                        batch.add('landmark_outer_curtain', unitBox, materials.curtainGlass, outX, slabY + floorH * 0.5 + 0.2, outZ, outW, floorH - 0.45, 0.35, ang, 0);
                    }
                }
            }

            // 環形商場南北兩側設置雙跑無障礙坡道階梯（連通 1F → 2F → 3F 開放走廊）
            this._addWalkableRampStairs({
                id: 'landmark_atrium_ramp_1to2',
                startX: -48, endX: -48, startZ: 24, endZ: 6,
                startY: 0.45, endY: 4.05, width: 3.6, steps: 18,
                material: materials.concrete, batchKey: 'landmark_stairs'
            }, batch);
            this._addWalkableRampStairs({
                id: 'landmark_atrium_ramp_2to3',
                startX: 48, endX: 48, startZ: -24, endZ: -6,
                startY: 4.05, endY: 7.65, width: 3.6, steps: 18,
                material: materials.concrete, batchKey: 'landmark_stairs'
            }, batch);

            // 外圍 16 根斜向巨型鋼骨桁架均勻支撐（每 22.5° 一根，嚴格落地承重）
            for (let t = 0; t < 16; t++) {
                const ang = (t * Math.PI * 2) / 16;
                const baseR = outerR + 6.5;
                const topR = outerR - 1.5;
                const midR = (baseR + topR) * 0.5;
                const bx = Math.sin(ang) * midR;
                const bz = Math.cos(ang) * midR;
                const tiltAngle = Math.atan2(baseR - topR, 11.4);

                const truss = new THREE.Mesh(new THREE.BoxGeometry(1.1, 12.2, 1.4), materials.steelDark);
                truss.position.set(bx, 5.7, bz);
                truss.rotation.y = ang;
                truss.rotation.x = tiltAngle;
                truss.castShadow = true;
                this._disposables.push(truss.geometry);
                this.rootGroup.add(truss);

                this._registerLogicalCollider({
                    id: 'landmark_truss_' + t,
                    kind: 'steel_truss',
                    x: bx,
                    z: bz,
                    width: 1.6,
                    height: 11.4,
                    depth: 2.2,
                    baseY: 0,
                    surfaceType: 'steel'
                });
            }

            // 2. 中庭正中央：【雙子結構蒼穹通訊塔】（四根主承重鋼柱 + X型抗風斜撐，總高 180 單位 = 50 層模數）
            const towerH = 180.0;
            const towerCenters = [
                { id: 'twin_west', x: -16.0, z: 0.0 },
                { id: 'twin_east', x: 16.0, z: 0.0 }
            ];
            const halfSpan = 6.0; // 每座塔柱網 12 × 12 單位

            for (let tw = 0; tw < towerCenters.length; tw++) {
                const tc = towerCenters[tw];

                // 四根主承重鋼柱（貫穿 y = 0 .. 180）
                const colOffsets = [
                    [-halfSpan, -halfSpan],
                    [halfSpan, -halfSpan],
                    [-halfSpan, halfSpan],
                    [halfSpan, halfSpan]
                ];
                for (let c = 0; c < colOffsets.length; c++) {
                    const cx = tc.x + colOffsets[c][0];
                    const cz = tc.z + colOffsets[c][1];
                    this._addStructuralBox({
                        id: tc.id + '_main_col_' + c,
                        kind: 'landmark_tower_column',
                        x: cx,
                        z: cz,
                        width: 1.4,
                        height: towerH,
                        depth: 1.4,
                        yOffset: 0,
                        useAbsoluteY: true,
                        material: materials.steelDark,
                        surfaceType: 'steel'
                    });
                }

                // 內部核心筒幕牆（y = 0 .. 162）
                batch.add('twin_tower_core', unitBox, materials.curtainExo, tc.x, 81.0, tc.z, 9.6, 162.0, 9.6, 0, 0);

                // 每 18 單位（5 層模數）配置水平鋼環梁與 X 型抗風斜撐
                for (let y = 0; y < 162; y += 18) {
                    const midY = y + 9.0;
                    // 水平鋼環梁
                    batch.add('tower_ring_beam', unitBox, materials.steelDark, tc.x, y + 18.0, tc.z - halfSpan, 13.4, 0.8, 0.8, 0, 0);
                    batch.add('tower_ring_beam', unitBox, materials.steelDark, tc.x, y + 18.0, tc.z + halfSpan, 13.4, 0.8, 0.8, 0, 0);
                    batch.add('tower_ring_beam', unitBox, materials.steelDark, tc.x - halfSpan, y + 18.0, tc.z, 0.8, 0.8, 13.4, 0, 0);
                    batch.add('tower_ring_beam', unitBox, materials.steelDark, tc.x + halfSpan, y + 18.0, tc.z, 0.8, 0.8, 13.4, 0, 0);

                    // X 型抗風斜撐（前後左右四立面）
                    const diagAngle = Math.atan2(12.0, 18.0);
                    const diagLen = Math.hypot(12.0, 18.0);
                    const braceGeo = new THREE.BoxGeometry(0.42, diagLen, 0.42);
                    this._disposables.push(braceGeo);

                    const addXBrace = (bx, bz, rotY) => {
                        const b1 = new THREE.Mesh(braceGeo, materials.steelDark);
                        b1.position.set(bx, midY, bz);
                        b1.rotation.y = rotY;
                        b1.rotation.z = diagAngle;
                        this.rootGroup.add(b1);

                        const b2 = new THREE.Mesh(braceGeo, materials.steelDark);
                        b2.position.set(bx, midY, bz);
                        b2.rotation.y = rotY;
                        b2.rotation.z = -diagAngle;
                        this.rootGroup.add(b2);
                    };

                    addXBrace(tc.x, tc.z - halfSpan, 0);
                    addXBrace(tc.x, tc.z + halfSpan, 0);
                    addXBrace(tc.x - halfSpan, tc.z, Math.PI * 0.5);
                    addXBrace(tc.x + halfSpan, tc.z, Math.PI * 0.5);
                }

                // 塔頂通訊桅杆與航空警示紅燈（y = 180 .. 204）
                batch.add('tower_spire', unitBox, materials.steelDark, tc.x, 192.0, tc.z, 0.7, 24.0, 0.7, 0, 0);
                batch.add('tower_beacon', unitBox, materials.beaconRed, tc.x, 204.5, tc.z, 0.9, 0.9, 0.9, 0, 0);
            }

            // 3. 三座桁架式玻璃空中連廊：精準對接 y = 54.0 (15F)、y = 108.0 (30F)、y = 151.2 (42F)
            const skybridgeLevels = [
                { floor: 15, y: 54.0 },
                { floor: 30, y: 108.0 },
                { floor: 42, y: 151.2 }
            ];

            for (let b = 0; b < skybridgeLevels.length; b++) {
                const lv = skybridgeLevels[b];
                // 連廊橋面（跨距 X ∈ [-22, +22]，寬 8.0 單位）
                this._addStructuralBox({
                    id: 'landmark_skybridge_deck_f' + lv.floor,
                    kind: 'skybridge_deck',
                    x: 0,
                    z: 0,
                    width: 44.0,
                    height: 0.6,
                    depth: 8.0,
                    yOffset: lv.y,
                    useAbsoluteY: true,
                    material: materials.steelDark,
                    surfaceType: 'steel'
                });

                // 連廊頂棚與兩側玻璃護壁
                batch.add('skybridge_roof', unitBox, materials.steelDark, 0, lv.y + 3.8, 0, 44.0, 0.45, 8.4, 0, 0);
                this._addStructuralBox({
                    id: 'landmark_skybridge_rail_n_f' + lv.floor,
                    kind: 'skybridge_rail',
                    x: 0,
                    z: -3.85,
                    width: 44.0,
                    height: 1.2,
                    depth: 0.3,
                    yOffset: lv.y + 0.6,
                    useAbsoluteY: true,
                    material: materials.windowGlass,
                    surfaceType: 'glass',
                    blocksBullets: false
                });
                this._addStructuralBox({
                    id: 'landmark_skybridge_rail_s_f' + lv.floor,
                    kind: 'skybridge_rail',
                    x: 0,
                    z: 3.85,
                    width: 44.0,
                    height: 1.2,
                    depth: 0.3,
                    yOffset: lv.y + 0.6,
                    useAbsoluteY: true,
                    material: materials.windowGlass,
                    surfaceType: 'glass',
                    blocksBullets: false
                });
            }

            // 4. 高速工業貨梯昇降平台與登塔連接步梯（連通底層中庭 y=0 與三層空中連廊）
            this._addWalkableRampStairs({
                id: 'landmark_freight_lift_ramp_1',
                startX: -28.0, endX: -22.0, startZ: -12.0, endZ: 0.0,
                startY: 0.0, endY: 54.6, width: 3.2, steps: 54,
                material: materials.hazardYellow, batchKey: 'landmark_lift_steps', surfaceType: 'steel'
            }, batch);
            this._addWalkableRampStairs({
                id: 'landmark_freight_lift_ramp_2',
                startX: 28.0, endX: 22.0, startZ: 12.0, endZ: 0.0,
                startY: 54.6, endY: 108.6, width: 3.2, steps: 54,
                material: materials.hazardYellow, batchKey: 'landmark_lift_steps', surfaceType: 'steel'
            }, batch);
            this._addWalkableRampStairs({
                id: 'landmark_freight_lift_ramp_3',
                startX: -26.0, endX: -22.0, startZ: 10.0, endZ: 0.0,
                startY: 108.6, endY: 151.8, width: 3.2, steps: 44,
                material: materials.hazardYellow, batchKey: 'landmark_lift_steps', surfaceType: 'steel'
            }, batch);
        }

        // ====================================================================
        // 5. 都市高架橋與立體交通樞紐網（X = ±500, Z = ±500，高 10.8m，寬 16m）
        // ====================================================================

        _buildUrbanViaductNetwork(materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const deckY = ARCHITECT_CONSTRAINTS.viaductHeight;     // 10.8
            const deckW = ARCHITECT_CONSTRAINTS.viaductWidth;      // 16.0
            const pierStep = ARCHITECT_CONSTRAINTS.viaductPierSpacing; // 32.0
            const rampStep = ARCHITECT_CONSTRAINTS.viaductRampSpacing; // 300.0
            const viaductCoords = [-500, 500];

            // 1. 兩條南北向高架快速路（X = -500, X = +500）
            for (let i = 0; i < viaductCoords.length; i++) {
                const vx = viaductCoords[i];

                // 橋面主箱梁（分段註冊 AABB 碰撞，確保高幀率與射線精準度）
                for (let z0 = -980; z0 < 980; z0 += 100) {
                    const segCenterZ = z0 + 50;
                    batch.add('viaduct_asphalt_ns', unitBox, materials.asphalt, vx, deckY + 0.05, segCenterZ, deckW - 1.2, 0.1, 100.0, 0, 0);
                    this._registerLogicalCollider({
                        id: 'viaduct_ns_deck_' + i + '_' + z0,
                        kind: 'viaduct_deck',
                        x: vx,
                        z: segCenterZ,
                        width: deckW,
                        height: 0.9,
                        depth: 100.0,
                        baseY: deckY - 0.9,
                        surfaceType: 'concrete'
                    });
                    batch.add('viaduct_girder_ns', unitBox, materials.concrete, vx, deckY - 0.45, segCenterZ, deckW, 0.9, 100.0, 0, 0);

                    // 兩側 1.1m 高混凝土防撞護欄
                    this._registerLogicalCollider({
                        id: 'viaduct_ns_rail_w_' + i + '_' + z0,
                        kind: 'viaduct_barrier',
                        x: vx - deckW * 0.5 + 0.35,
                        z: segCenterZ,
                        width: 0.7,
                        height: 1.1,
                        depth: 100.0,
                        baseY: deckY,
                        surfaceType: 'concrete'
                    });
                    this._registerLogicalCollider({
                        id: 'viaduct_ns_rail_e_' + i + '_' + z0,
                        kind: 'viaduct_barrier',
                        x: vx + deckW * 0.5 - 0.35,
                        z: segCenterZ,
                        width: 0.7,
                        height: 1.1,
                        depth: 100.0,
                        baseY: deckY,
                        surfaceType: 'concrete'
                    });
                    batch.add('viaduct_barrier_ns', unitBox, materials.lightArchitectural, vx - deckW * 0.5 + 0.35, deckY + 0.55, segCenterZ, 0.7, 1.1, 100.0, 0, 0);
                    batch.add('viaduct_barrier_ns', unitBox, materials.lightArchitectural, vx + deckW * 0.5 - 0.35, deckY + 0.55, segCenterZ, 0.7, 1.1, 100.0, 0, 0);
                }

                // 每 32 單位在橋面中央隔離帶正下方精準立起 T 型鋼筋混凝土橋墩（避開東西高架交叉口）
                for (let pz = -960; pz <= 960; pz += pierStep) {
                    if (Math.abs(Math.abs(pz) - 500) < 16) continue;
                    // 立柱（寬 2.2 × 深 2.4 × 高 9.0，嚴格位於中央隔離帶）
                    batch.add('viaduct_pier_col', unitBox, materials.concrete, vx, 4.5, pz, 2.2, 9.0, 2.4, 0, 0);
                    // T 型帽梁（寬 14.4 × 高 1.1 × 深 2.8）
                    batch.add('viaduct_pier_cap', unitBox, materials.concrete, vx, 9.45, pz, 14.4, 1.1, 2.8, 0, 0);
                    this._registerLogicalCollider({
                        id: 'viaduct_ns_pier_' + i + '_' + pz,
                        kind: 'bridge_pier',
                        x: vx,
                        z: pz,
                        width: 2.2,
                        height: 9.0,
                        depth: 2.4,
                        baseY: 0,
                        surfaceType: 'concrete'
                    });
                }

                // 每 300 單位設置標準坡度上下匝道與人行天橋
                for (let rz = -600; rz <= 600; rz += rampStep) {
                    const rampSign = vx < 0 ? 1 : -1;
                    const rampX = vx + rampSign * (deckW * 0.5 + 3.0);
                    this._addWalkableRampStairs({
                        id: 'viaduct_ns_ramp_' + i + '_' + rz,
                        startX: rampX, endX: rampX,
                        startZ: rz + 48, endZ: rz,
                        startY: 0.0, endY: deckY,
                        width: 5.2, steps: 24,
                        material: materials.asphalt, batchKey: 'viaduct_ramp_step', surfaceType: 'concrete'
                    }, batch);
                    // 匝道頂部連接平台
                    this._addStructuralBox({
                        id: 'viaduct_ns_ramp_pad_' + i + '_' + rz,
                        kind: 'viaduct_ramp_landing',
                        x: vx + rampSign * (deckW * 0.5 + 2.6),
                        z: rz - 2.6,
                        width: 6.0,
                        height: 0.6,
                        depth: 5.2,
                        yOffset: deckY - 0.6,
                        useAbsoluteY: true,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                }
            }

            // 2. 兩條東西向高架快速路（Z = -500, Z = +500，在與南北高架交匯處升至 y = 14.4 形成立體雙層樞紐）
            for (let j = 0; j < viaductCoords.length; j++) {
                const vz = viaductCoords[j];

                for (let x0 = -980; x0 < 980; x0 += 100) {
                    const segCenterX = x0 + 50;
                    const isOverpass = Math.abs(Math.abs(segCenterX) - 500) <= 50;
                    const curDeckY = isOverpass ? deckY + 3.6 : deckY;

                    batch.add('viaduct_asphalt_ew', unitBox, materials.asphalt, segCenterX, curDeckY + 0.05, vz, 100.0, 0.1, deckW - 1.2, 0, 0);
                    batch.add('viaduct_girder_ew', unitBox, materials.concrete, segCenterX, curDeckY - 0.45, vz, 100.0, 0.9, deckW, 0, 0);
                    this._registerLogicalCollider({
                        id: 'viaduct_ew_deck_' + j + '_' + x0,
                        kind: 'viaduct_deck',
                        x: segCenterX,
                        z: vz,
                        width: 100.0,
                        height: 0.9,
                        depth: deckW,
                        baseY: curDeckY - 0.9,
                        surfaceType: 'concrete'
                    });

                    // 兩側 1.1m 防撞護欄
                    this._registerLogicalCollider({
                        id: 'viaduct_ew_rail_n_' + j + '_' + x0,
                        kind: 'viaduct_barrier',
                        x: segCenterX,
                        z: vz - deckW * 0.5 + 0.35,
                        width: 100.0,
                        height: 1.1,
                        depth: 0.7,
                        baseY: curDeckY,
                        surfaceType: 'concrete'
                    });
                    this._registerLogicalCollider({
                        id: 'viaduct_ew_rail_s_' + j + '_' + x0,
                        kind: 'viaduct_barrier',
                        x: segCenterX,
                        z: vz + deckW * 0.5 - 0.35,
                        width: 100.0,
                        height: 1.1,
                        depth: 0.7,
                        baseY: curDeckY,
                        surfaceType: 'concrete'
                    });
                    batch.add('viaduct_barrier_ew', unitBox, materials.lightArchitectural, segCenterX, curDeckY + 0.55, vz - deckW * 0.5 + 0.35, 100.0, 1.1, 0.7, 0, 0);
                    batch.add('viaduct_barrier_ew', unitBox, materials.lightArchitectural, segCenterX, curDeckY + 0.55, vz + deckW * 0.5 - 0.35, 100.0, 1.1, 0.7, 0, 0);
                }

                // 每 32 單位中央隔離帶 T 型橋墩
                for (let px = -960; px <= 960; px += pierStep) {
                    if (Math.abs(Math.abs(px) - 500) < 16) continue;
                    batch.add('viaduct_pier_col_ew', unitBox, materials.concrete, px, 4.5, vz, 2.4, 9.0, 2.2, 0, 0);
                    batch.add('viaduct_pier_cap_ew', unitBox, materials.concrete, px, 9.45, vz, 2.8, 1.1, 14.4, 0, 0);
                    this._registerLogicalCollider({
                        id: 'viaduct_ew_pier_' + j + '_' + px,
                        kind: 'bridge_pier',
                        x: px,
                        z: vz,
                        width: 2.4,
                        height: 9.0,
                        depth: 2.2,
                        baseY: 0,
                        surfaceType: 'concrete'
                    });
                }

                // 每 300 單位設置標準坡度上下匝道
                for (let rx = -600; rx <= 600; rx += rampStep) {
                    const rampSign = vz < 0 ? 1 : -1;
                    const rampZ = vz + rampSign * (deckW * 0.5 + 3.0);
                    this._addWalkableRampStairs({
                        id: 'viaduct_ew_ramp_' + j + '_' + rx,
                        startX: rx + 48, endX: rx,
                        startZ: rampZ, endZ: rampZ,
                        startY: 0.0, endY: deckY,
                        width: 5.2, steps: 24,
                        material: materials.asphalt, batchKey: 'viaduct_ramp_step', surfaceType: 'concrete'
                    }, batch);
                    this._addStructuralBox({
                        id: 'viaduct_ew_ramp_pad_' + j + '_' + rx,
                        kind: 'viaduct_ramp_landing',
                        x: rx - 2.6,
                        z: vz + rampSign * (deckW * 0.5 + 2.6),
                        width: 5.2,
                        height: 0.6,
                        depth: 6.0,
                        yOffset: deckY - 0.6,
                        useAbsoluteY: true,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                }
            }
        }

        // ====================================================================
        // 四大建築工程級約束核心生成引擎（4.0m 模數牆體、門窗、轉角柱與 8×8 核心筒）
        // ====================================================================

        /**
         * 生成符合規範的四、三、二、一模數面標準立面單元（4.0 寬 × 3.6 高）與轉角 0.6 × 0.6 承重柱
         * @param {Object} cfg - { idPrefix, minX, minZ, cellsX, cellsZ, baseY, floorH, wallMat, frameMat, glassMat, hasDoors, windowStyle, batch }
         */
        _emitModularFloorPerimeter(cfg) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const M = ARCHITECT_CONSTRAINTS.moduleSize;       // 4.0
            const W_THICK = ARCHITECT_CONSTRAINTS.wallThickness; // 0.4
            const C_SIZE = ARCHITECT_CONSTRAINTS.columnSize;   // 0.6
            const floorH = cfg.floorH || ARCHITECT_CONSTRAINTS.floorHeight; // 3.6
            const baseY = cfg.baseY;
            const maxX = cfg.minX + cfg.cellsX * M;
            const maxZ = cfg.minZ + cfg.cellsZ * M;
            const batch = cfg.batch;

            // 1. 四角 0.6 × 0.6 鋼筋混凝土承重柱（消除轉角穿幫與縫隙）
            const corners = [
                [cfg.minX, cfg.minZ],
                [maxX, cfg.minZ],
                [cfg.minX, maxZ],
                [maxX, maxZ]
            ];
            for (let c = 0; c < corners.length; c++) {
                batch.add('struct_corner_col', unitBox, cfg.columnMat || cfg.wallMat, corners[c][0], baseY + floorH * 0.5, corners[c][1], C_SIZE, floorH, C_SIZE, 0, 0);
            }

            // 單一立面單元生成器（沿 X 或 Z 軸，嚴格對齊 4.0 模數）
            const emitFacadeBay = (bx, bz, alongX, isDoorBay, bayIdx) => {
                const wallW = alongX ? M : W_THICK;
                const wallD = alongX ? W_THICK : M;

                if (cfg.windowStyle === 'curtain') {
                    // 摩天大樓工業級幕牆模組
                    batch.add(cfg.curtainBatchKey || 'curtain_panel', unitBox, cfg.curtainMat, bx, baseY + floorH * 0.5, bz, wallW, floorH, wallD, 0, 0);
                    this._registerLogicalCollider({
                        id: cfg.idPrefix + '_curtain_' + bayIdx,
                        kind: 'exterior_wall',
                        x: bx, z: bz, width: wallW, height: floorH, depth: wallD, baseY: baseY,
                        surfaceType: 'glass'
                    });
                    return;
                }

                if (isDoorBay) {
                    // 標準門洞單元：寬 1.2 × 高 2.2，底部嚴格貼齊 Y = baseY
                    const doorW = ARCHITECT_CONSTRAINTS.doorWidth;   // 1.2
                    const doorH = ARCHITECT_CONSTRAINTS.doorHeight;  // 2.2
                    const pierSpan = (M - doorW) * 0.5;              // 1.4
                    const headerH = floorH - doorH;                  // 1.4

                    if (alongX) {
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx - (doorW * 0.5 + pierSpan * 0.5), baseY + floorH * 0.5, bz, pierSpan, floorH, W_THICK, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx + (doorW * 0.5 + pierSpan * 0.5), baseY + floorH * 0.5, bz, pierSpan, floorH, W_THICK, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + doorH + headerH * 0.5, bz, doorW, headerH, W_THICK, 0, 0);
                        // 門框過梁
                        batch.add('window_frame', unitBox, cfg.frameMat, bx, baseY + doorH - 0.05, bz, doorW + 0.12, 0.1, W_THICK + 0.08, 0, 0);

                        this._registerLogicalCollider({
                            id: cfg.idPrefix + '_door_l_' + bayIdx, kind: 'exterior_wall',
                            x: bx - (doorW * 0.5 + pierSpan * 0.5), z: bz, width: pierSpan, height: floorH, depth: W_THICK, baseY: baseY
                        });
                        this._registerLogicalCollider({
                            id: cfg.idPrefix + '_door_r_' + bayIdx, kind: 'exterior_wall',
                            x: bx + (doorW * 0.5 + pierSpan * 0.5), z: bz, width: pierSpan, height: floorH, depth: W_THICK, baseY: baseY
                        });
                    } else {
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + floorH * 0.5, bz - (doorW * 0.5 + pierSpan * 0.5), W_THICK, floorH, pierSpan, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + floorH * 0.5, bz + (doorW * 0.5 + pierSpan * 0.5), W_THICK, floorH, pierSpan, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + doorH + headerH * 0.5, bz, W_THICK, headerH, doorW, 0, 0);
                        batch.add('window_frame', unitBox, cfg.frameMat, bx, baseY + doorH - 0.05, bz, W_THICK + 0.08, 0.1, doorW + 0.12, 0, 0);

                        this._registerLogicalCollider({
                            id: cfg.idPrefix + '_door_l_' + bayIdx, kind: 'exterior_wall',
                            x: bx, z: bz - (doorW * 0.5 + pierSpan * 0.5), width: W_THICK, height: floorH, depth: pierSpan, baseY: baseY
                        });
                        this._registerLogicalCollider({
                            id: cfg.idPrefix + '_door_r_' + bayIdx, kind: 'exterior_wall',
                            x: bx, z: bz + (doorW * 0.5 + pierSpan * 0.5), width: W_THICK, height: floorH, depth: pierSpan, baseY: baseY
                        });
                    }
                } else {
                    // 標準窗戶單元：離地 1.0 單位，寬 2.4 × 高 1.8，嵌入金屬窗框與玻璃
                    const winW = ARCHITECT_CONSTRAINTS.windowWidth;   // 2.4
                    const winH = ARCHITECT_CONSTRAINTS.windowHeight;  // 1.8
                    const sillH = ARCHITECT_CONSTRAINTS.windowSillY;  // 1.0
                    const headerH = floorH - sillH - winH;            // 0.8
                    const pierSpan = (M - winW) * 0.5;                // 0.8

                    if (alongX) {
                        // 下窗台牆 + 上過梁牆 + 左右窗間牆
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + sillH * 0.5, bz, M, sillH, W_THICK, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + sillH + winH + headerH * 0.5, bz, M, headerH, W_THICK, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx - (winW * 0.5 + pierSpan * 0.5), baseY + sillH + winH * 0.5, bz, pierSpan, winH, W_THICK, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx + (winW * 0.5 + pierSpan * 0.5), baseY + sillH + winH * 0.5, bz, pierSpan, winH, W_THICK, 0, 0);
                        // 金屬窗框與玻璃
                        batch.add('window_frame', unitBox, cfg.frameMat, bx, baseY + sillH + 0.04, bz, winW, 0.08, W_THICK + 0.06, 0, 0);
                        batch.add('window_frame', unitBox, cfg.frameMat, bx, baseY + sillH + winH - 0.04, bz, winW, 0.08, W_THICK + 0.06, 0, 0);
                        batch.add('window_glass', unitBox, cfg.glassMat, bx, baseY + sillH + winH * 0.5, bz, winW - 0.12, winH - 0.12, 0.06, 0, 0);
                    } else {
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + sillH * 0.5, bz, W_THICK, sillH, M, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + sillH + winH + headerH * 0.5, bz, W_THICK, headerH, M, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + sillH + winH * 0.5, bz - (winW * 0.5 + pierSpan * 0.5), W_THICK, winH, pierSpan, 0, 0);
                        batch.add('modular_wall', unitBox, cfg.wallMat, bx, baseY + sillH + winH * 0.5, bz + (winW * 0.5 + pierSpan * 0.5), W_THICK, winH, pierSpan, 0, 0);
                        batch.add('window_frame', unitBox, cfg.frameMat, bx, baseY + sillH + 0.04, bz, W_THICK + 0.06, 0.08, winW, 0, 0);
                        batch.add('window_frame', unitBox, cfg.frameMat, bx, baseY + sillH + winH - 0.04, bz, W_THICK + 0.06, 0.08, winW, 0, 0);
                        batch.add('window_glass', unitBox, cfg.glassMat, bx, baseY + sillH + winH * 0.5, bz, 0.06, winH - 0.12, winW - 0.12, 0, 0);
                    }

                    // 窗牆註冊實體阻擋碰撞（防止穿牆）
                    this._registerLogicalCollider({
                        id: cfg.idPrefix + '_winwall_' + bayIdx,
                        kind: 'exterior_wall',
                        x: bx, z: bz, width: wallW, height: floorH, depth: wallD, baseY: baseY,
                        surfaceType: 'concrete'
                    });
                }
            };

            let bayCounter = 0;
            const midCellX = Math.floor(cfg.cellsX * 0.5);
            const midCellZ = Math.floor(cfg.cellsZ * 0.5);

            // 南北兩側外牆（沿 X 軸）
            for (let ix = 0; ix < cfg.cellsX; ix++) {
                const bx = cfg.minX + (ix + 0.5) * M;
                const isDoor = Boolean(cfg.hasDoors && ix === midCellX);
                emitFacadeBay(bx, cfg.minZ, true, isDoor, bayCounter++);
                emitFacadeBay(bx, maxZ, true, isDoor, bayCounter++);
            }

            // 東西兩側外牆（沿 Z 軸）
            for (let iz = 0; iz < cfg.cellsZ; iz++) {
                const bz = cfg.minZ + (iz + 0.5) * M;
                const isDoor = Boolean(cfg.hasDoors && iz === midCellZ);
                emitFacadeBay(cfg.minX, bz, false, isDoor, bayCounter++);
                emitFacadeBay(maxX, bz, false, isDoor, bayCounter++);
            }
        }

        /**
         * 生成 8.0 × 8.0 單位（2 × 2 結構格）垂直貫通核心筒：雙跑剪刀式樓梯（0.2m 階高 × 0.3m 階深）＋ 電梯井
         */
        _emitVerticalCore(idPrefix, coreMinX, coreMinZ, floors, floorH, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const totalH = floors * floorH;
            const coreCX = coreMinX + 4.0;
            const coreCZ = coreMinZ + 4.0;

            // 電梯井核心牆體（佔核心筒東半側 3.6 × 7.6 區域）
            this._registerLogicalCollider({
                id: idPrefix + '_elevator_shaft',
                kind: 'elevator_core',
                x: coreCX + 2.0,
                z: coreCZ,
                width: 3.4,
                height: totalH,
                depth: 7.4,
                baseY: 0,
                surfaceType: 'concrete'
            });
            batch.add('core_elevator_shaft', unitBox, materials.darkConcrete, coreCX + 2.0, totalH * 0.5, coreCZ, 3.4, totalH, 7.4, 0, 0);

            // 西半側雙跑剪刀式樓梯（精準銜接每層樓板與中間休息平台）
            for (let f = 0; f < floors; f++) {
                const y0 = f * floorH;
                const yMid = y0 + floorH * 0.5;
                const yTop = y0 + floorH;

                // 第一跑樓梯（向北上行至中間平台 yMid）
                this._addWalkableRampStairs({
                    id: idPrefix + '_scissor_a_f' + f,
                    startX: coreMinX + 1.1, endX: coreMinX + 1.1,
                    startZ: coreMinZ + 6.2, endZ: coreMinZ + 2.2,
                    startY: y0, endY: yMid,
                    width: 1.5, steps: Math.round((floorH * 0.5) / 0.2),
                    material: materials.concrete, batchKey: 'core_stair_step'
                }, batch);

                // 中間休息平台（yMid）
                this._registerLogicalCollider({
                    id: idPrefix + '_landing_mid_f' + f,
                    kind: 'stair_landing',
                    x: coreMinX + 2.0, z: coreMinZ + 1.2,
                    width: 3.6, height: 0.3, depth: 2.0, baseY: yMid - 0.3
                });
                batch.add('core_landing', unitBox, materials.concrete, coreMinX + 2.0, yMid - 0.15, coreMinZ + 1.2, 3.6, 0.3, 2.0, 0, 0);

                // 第二跑樓梯（折返向南上行至上層樓板 yTop）
                this._addWalkableRampStairs({
                    id: idPrefix + '_scissor_b_f' + f,
                    startX: coreMinX + 2.8, endX: coreMinX + 2.8,
                    startZ: coreMinZ + 2.2, endZ: coreMinZ + 6.2,
                    startY: yMid, endY: yTop,
                    width: 1.5, steps: Math.round((floorH * 0.5) / 0.2),
                    material: materials.concrete, batchKey: 'core_stair_step'
                }, batch);
            }
        }

        /**
         * 屋頂 1.2m 高混凝土女兒牆圍欄
         */
        _emitRoofParapet(idPrefix, minX, minZ, cellsX, cellsZ, roofY, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const M = ARCHITECT_CONSTRAINTS.moduleSize;
            const pH = ARCHITECT_CONSTRAINTS.parapetHeight; // 1.2
            const w = cellsX * M;
            const d = cellsZ * M;
            const cx = minX + w * 0.5;
            const cz = minZ + d * 0.5;

            const walls = [
                { id: idPrefix + '_par_n', x: cx, z: minZ + 0.2, w: w, d: 0.4 },
                { id: idPrefix + '_par_s', x: cx, z: minZ + d - 0.2, w: w, d: 0.4 },
                { id: idPrefix + '_par_w', x: minX + 0.2, z: cz, w: 0.4, d: d },
                { id: idPrefix + '_par_e', x: minX + w - 0.2, z: cz, w: 0.4, d: d }
            ];
            for (let i = 0; i < walls.length; i++) {
                const pw = walls[i];
                batch.add('roof_parapet', unitBox, materials.concrete, pw.x, roofY + pH * 0.5, pw.z, pw.w, pH, pw.d, 0, 0);
                this._registerLogicalCollider({
                    id: pw.id, kind: 'parapet', x: pw.x, z: pw.z, width: pw.w, height: pH, depth: pw.d, baseY: roofY
                });
            }
        }

        // ====================================================================
        // 1. 摩天商業金融區（約 60 區塊，22 ~ 38 層，高度 79.2 ~ 136.8 單位）
        // ====================================================================

        _buildFinancialCbdBlock(info, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const M = ARCHITECT_CONSTRAINTS.moduleSize;
            const floorH = ARCHITECT_CONSTRAINTS.floorHeight; // 3.6
            const seed = hash2D(info.gx, info.gz);
            const seed2 = hash2D(info.gz + 17, info.gx + 31);

            // 可建地左上角座標（嚴格對齊 4.0 模數：cx - 34 = -950 + gx*100 - 34，調整至 4.0 倍數）
            const lotMinX = info.minX + 16; // -1000 + gx*100 + 16（嚴格為 4 的倍數！）
            const lotMinZ = info.minZ + 16;

            // 層數 22 ~ 38 層（高度 79.2 ~ 136.8 單位）
            const floors = 22 + Math.floor(seed * 17);
            const totalH = floors * floorH;

            // 幕牆風格：深藍反射玻璃 / 灰白鋁板豎向百葉 / 外露黑色鋼結構框架
            const styleIdx = (info.gx + info.gz) % 3;
            const curtainMat = styleIdx === 0 ? materials.curtainGlass : (styleIdx === 1 ? materials.curtainLouver : materials.curtainExo);
            const curtainKey = styleIdx === 0 ? 'cbd_curtain_glass' : (styleIdx === 1 ? 'cbd_curtain_louver' : 'cbd_curtain_exo');

            // 標準建築平面組合：L型、工字型、十字型、切角矩形（全部基於 17×17 的 4.0m 網格）
            const planType = (info.gx * 3 + info.gz * 5) % 4;
            const wings = [];
            if (planType === 0) {
                // 十字型（Cross）
                wings.push({ gx0: 4, gz0: 1, cw: 9, cd: 15 });
                wings.push({ gx0: 1, gz0: 4, cw: 15, cd: 9 });
            } else if (planType === 1) {
                // L 型（L-Shape）
                wings.push({ gx0: 1, gz0: 1, cw: 8, cd: 15 });
                wings.push({ gx0: 1, gz0: 9, cw: 15, cd: 7 });
            } else if (planType === 2) {
                // 工字型（I-Shape）
                wings.push({ gx0: 2, gz0: 1, cw: 13, cd: 4 });
                wings.push({ gx0: 5, gz0: 5, cw: 7, cd: 7 });
                wings.push({ gx0: 2, gz0: 12, cw: 13, cd: 4 });
            } else {
                // 切角矩形（Stepped / Chamfered Rectangle）
                wings.push({ gx0: 2, gz0: 2, cw: 13, cd: 13 });
                wings.push({ gx0: 4, gz0: 1, cw: 9, cd: 15 });
            }

            // 生成可進入的 1F 大廳（門窗開孔 + 8×8 核心筒樓梯）與上層超高層幕牆主體
            const mainWing = wings[0];
            const bMinX = lotMinX + mainWing.gx0 * M;
            const bMinZ = lotMinZ + mainWing.gz0 * M;
            const bW = mainWing.cw * M;
            const bD = mainWing.cd * M;
            const bCX = bMinX + bW * 0.5;
            const bCZ = bMinZ + bD * 0.5;

            // 1F 大廳標準門窗開孔
            this._emitModularFloorPerimeter({
                idPrefix: 'cbd_' + info.gx + '_' + info.gz + '_f0',
                minX: bMinX, minZ: bMinZ, cellsX: mainWing.cw, cellsZ: mainWing.cd,
                baseY: 0, floorH: floorH, wallMat: materials.lightArchitectural,
                frameMat: materials.steelDark, glassMat: materials.windowGlass,
                hasDoors: true, windowStyle: 'standard', batch: batch
            });

            // 垂直貫通核心筒（1F ~ 4F 實體雙跑樓梯 + 全高電梯井）
            this._emitVerticalCore(
                'cbd_' + info.gx + '_' + info.gz,
                bMinX + Math.floor(mainWing.cw * 0.5 - 1) * M,
                bMinZ + Math.floor(mainWing.cd * 0.5 - 1) * M,
                4, floorH, materials, batch
            );

            // 2F ~ 頂層主體（所有翼樓 100% 落地承重，零懸空）
            for (let wIdx = 0; wIdx < wings.length; wIdx++) {
                const wg = wings[wIdx];
                const wx0 = lotMinX + wg.gx0 * M;
                const wz0 = lotMinZ + wg.gz0 * M;
                const ww = wg.cw * M;
                const wd = wg.cd * M;
                const wcx = wx0 + ww * 0.5;
                const wcz = wz0 + wd * 0.5;
                const wingH = wIdx === 0 ? totalH : Math.max(14 * floorH, totalH - wIdx * 4 * floorH);
                const startY = wIdx === 0 ? floorH : 0;
                const bodyH = wingH - startY;

                batch.add(curtainKey, unitBox, curtainMat, wcx, startY + bodyH * 0.5, wcz, ww, bodyH, wd, 0, 0);
                this._registerLogicalCollider({
                    id: 'cbd_' + info.gx + '_' + info.gz + '_wing_' + wIdx,
                    kind: 'skyscraper_tower',
                    x: wcx, z: wcz, width: ww, height: bodyH, depth: wd, baseY: startY,
                    surfaceType: 'glass'
                });

                // 四角 0.6 × 0.6 鋼筋混凝土承重柱貫穿全高
                const cPts = [[wx0, wz0], [wx0 + ww, wz0], [wx0, wz0 + wd], [wx0 + ww, wz0 + wd]];
                for (let c = 0; c < 4; c++) {
                    batch.add('struct_corner_col', unitBox, materials.darkConcrete, cPts[c][0], wingH * 0.5, cPts[c][1], 0.6, wingH, 0.6, 0, 0);
                }
            }

            // 屋頂 1.2m 女兒牆、標準直升機停機坪（H 標線 + 四角防撞燈）、HVAC 空調機組與天線塔
            this._emitRoofParapet('cbd_' + info.gx + '_' + info.gz, bMinX, bMinZ, mainWing.cw, mainWing.cd, totalH, materials, batch);

            if (seed2 > 0.35) {
                // 直升機停機坪（16 × 16 圓形/八角平台 + H 字標線）
                batch.add('helipad_deck', unitBox, materials.darkConcrete, bCX, totalH + 0.15, bCZ, 16.0, 0.3, 16.0, 0, 0);
                batch.add('helipad_h', unitBox, materials.hazardYellow, bCX - 2.4, totalH + 0.32, bCZ, 0.9, 0.06, 7.2, 0, 0);
                batch.add('helipad_h', unitBox, materials.hazardYellow, bCX + 2.4, totalH + 0.32, bCZ, 0.9, 0.06, 7.2, 0, 0);
                batch.add('helipad_h', unitBox, materials.hazardYellow, bCX, totalH + 0.32, bCZ, 4.8, 0.06, 0.9, 0, 0);
                batch.add('tower_beacon', unitBox, materials.beaconRed, bCX - 7.5, totalH + 0.45, bCZ - 7.5, 0.45, 0.45, 0.45, 0, 0);
                batch.add('tower_beacon', unitBox, materials.beaconRed, bCX + 7.5, totalH + 0.45, bCZ + 7.5, 0.45, 0.45, 0.45, 0, 0);
            } else {
                // HVAC 中央空調機組與通訊天線塔
                batch.add('roof_hvac', unitBox, materials.lightArchitectural, bCX - 4.0, totalH + 1.1, bCZ, 4.8, 2.2, 3.6, 0, 0);
                batch.add('tower_spire', unitBox, materials.steelDark, bCX + 3.0, totalH + 7.0, bCZ, 0.45, 14.0, 0.45, 0, 0);
                batch.add('tower_beacon', unitBox, materials.beaconRed, bCX + 3.0, totalH + 14.2, bCZ, 0.5, 0.5, 0.5, 0, 0);
            }
        }

        // ====================================================================
        // 2. 高密度商住混合區（約 110 區塊，東側與南側 Grid，8m 十字內巷四等分）
        // ====================================================================

        _buildMixedCommercialBlock(info, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const M = ARCHITECT_CONSTRAINTS.moduleSize; // 4.0
            const shopH = ARCHITECT_CONSTRAINTS.shopFloorHeight; // 4.2（底層臨街商鋪挑高）
            const resH = ARCHITECT_CONSTRAINTS.floorHeight;      // 3.6（二層以上住宅層）

            // 每個 100 × 100 區塊內部被一條十字形 8 單位寬標準柏油內巷精準四等分
            batch.add('inner_alley_ns', unitBox, materials.asphalt, info.cx, 0.16, info.cz, 8.0, 0.04, 76.0, 0, 0);
            batch.add('inner_alley_ew', unitBox, materials.asphalt, info.cx, 0.16, info.cz, 76.0, 0.04, 8.0, 0, 0);

            // 四個子地塊（嚴格對齊 4.0 模數網格，每個子地塊 30 × 30 → 7 × 7 結構格 = 28 × 28）
            const quadrants = [
                { qx: info.minX + 16, qz: info.minZ + 16, idx: 0 },
                { qx: info.minX + 56, qz: info.minZ + 16, idx: 1 },
                { qx: info.minX + 16, qz: info.minZ + 56, idx: 2 },
                { qx: info.minX + 56, qz: info.minZ + 56, idx: 3 }
            ];

            // 基準住宅層數 3 ~ 8 層，相鄰子地塊屋頂高差嚴格控制在 1 層（3.6 單位）以內方便屋頂轉移
            const baseResFloors = 3 + ((info.gx * 5 + info.gz * 3) % 6);

            for (let q = 0; q < quadrants.length; q++) {
                const quad = quadrants[q];
                const cellsX = 7; // 28.0 單位
                const cellsZ = 7; // 28.0 單位
                const bW = cellsX * M;
                const bD = cellsZ * M;
                const deltaFloor = (q % 2 === 0) ? 0 : 1; // 高差 ≤ 1 層（3.6m）
                const resFloors = clamp(baseResFloors + deltaFloor, 2, 8);
                const roofY = shopH + resFloors * resH;
                const bId = 'mixed_' + info.gx + '_' + info.gz + '_q' + q;

                // 1. 底層（1F）：挑高 4.2 單位臨街商鋪（標準門窗 + 捲簾門 + 統一高度店招雨棚）
                this._emitModularFloorPerimeter({
                    idPrefix: bId + '_shop',
                    minX: quad.qx, minZ: quad.qz, cellsX: cellsX, cellsZ: cellsZ,
                    baseY: 0, floorH: shopH, wallMat: materials.darkConcrete,
                    frameMat: materials.steelDark, glassMat: materials.windowGlass,
                    hasDoors: true, windowStyle: 'standard', batch: batch
                });

                // 臨街商鋪統一高度店招雨棚（離地 y = 3.4m，外挑 1.2m）
                batch.add('shop_awning_ns', unitBox, materials.hazardYellow, quad.qx + bW * 0.5, 3.4, quad.qz - 0.6, bW, 0.32, 1.2, 0, 0);
                batch.add('shop_awning_ns', unitBox, materials.gantryBlue, quad.qx + bW * 0.5, 3.4, quad.qz + bD + 0.6, bW, 0.32, 1.2, 0, 0);

                // 2. 二層以上住宅層（每層 3.6m，逐層實體樓板 + 外挑 1.2m 混凝土陽台與金屬護欄）
                for (let rf = 0; rf < resFloors; rf++) {
                    const fY = shopH + rf * resH;
                    // 樓板
                    batch.add('floor_slab', unitBox, materials.concrete, quad.qx + bW * 0.5, fY - 0.15, quad.qz + bD * 0.5, bW, 0.3, bD, 0, 0);
                    this._registerLogicalCollider({
                        id: bId + '_slab_f' + rf, kind: 'building_floor',
                        x: quad.qx + bW * 0.5, z: quad.qz + bD * 0.5, width: bW, height: 0.3, depth: bD, baseY: fY - 0.3
                    });

                    // 住宅層標準 4.0×3.6 門窗立面（僅首個住宅層開陽台門，其余為標準窗）
                    this._emitModularFloorPerimeter({
                        idPrefix: bId + '_res_f' + rf,
                        minX: quad.qx, minZ: quad.qz, cellsX: cellsX, cellsZ: cellsZ,
                        baseY: fY, floorH: resH, wallMat: materials.lightArchitectural,
                        frameMat: materials.steelDark, glassMat: materials.windowGlass,
                        hasDoors: rf === 0, windowStyle: 'standard', batch: batch
                    });

                    // 外牆規則排列 1.2 單位深外挑混凝土陽台 + 金屬護欄（由底部 0.3m 混凝土懸臂托梁與立柱支撐）
                    for (let bx = 1; bx < cellsX - 1; bx += 2) {
                        const balX = quad.qx + (bx + 0.5) * M;
                        // 南北兩側陽台板與護欄
                        batch.add('balcony_slab', unitBox, materials.concrete, balX, fY + 0.12, quad.qz - 0.6, 3.6, 0.24, 1.2, 0, 0);
                        batch.add('balcony_rail', unitBox, materials.steelDark, balX, fY + 0.72, quad.qz - 1.15, 3.6, 1.0, 0.1, 0, 0);

                        batch.add('balcony_slab', unitBox, materials.concrete, balX, fY + 0.12, quad.qz + bD + 0.6, 3.6, 0.24, 1.2, 0, 0);
                        batch.add('balcony_rail', unitBox, materials.steelDark, balX, fY + 0.72, quad.qz + bD + 1.15, 3.6, 1.0, 0.1, 0, 0);
                    }
                }

                // 3. 屋頂樓板與 1.2m 女兒牆
                batch.add('floor_slab', unitBox, materials.concrete, quad.qx + bW * 0.5, roofY - 0.15, quad.qz + bD * 0.5, bW, 0.3, bD, 0, 0);
                this._registerLogicalCollider({
                    id: bId + '_roof_slab', kind: 'building_roof',
                    x: quad.qx + bW * 0.5, z: quad.qz + bD * 0.5, width: bW, height: 0.3, depth: bD, baseY: roofY - 0.3
                });
                this._emitRoofParapet(bId, quad.qx, quad.qz, cellsX, cellsZ, roofY, materials, batch);

                // 4. 內部 8 × 8 垂直貫通核心筒（雙跑剪刀式樓梯）＋ 外部消防鐵梯
                this._emitVerticalCore(bId, quad.qx + 2 * M, quad.qz + 2 * M, resFloors + 1, resH, materials, batch);
            }
        }

        // ====================================================================
        // 3. 現代科技園區與退台式公寓（約 80 區塊，北側 Grid，每 3 層內縮 4m 露台）
        // ====================================================================

        _buildTechTerracedBlock(info, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const M = ARCHITECT_CONSTRAINTS.moduleSize;     // 4.0
            const floorH = ARCHITECT_CONSTRAINTS.floorHeight; // 3.6
            const lotMinX = info.minX + 16;
            const lotMinZ = info.minZ + 16;

            // 中央幾何下沉中庭（X ∈ [lotMinX + 24, lotMinX + 44], Z ∈ [lotMinZ + 4, lotMinZ + 64]）
            // 兩側各配置 1 棟現代主義退台建築（層數 6 ~ 14 層，每隔 3 層嚴格沿 4.0m 網格向內退縮 1 格）
            const tiers = 2 + ((info.gx + info.gz) % 3); // 2~4 個退台階梯（6, 9, 12 層）
            const wingConfigs = [
                { id: 'west_terraced', gx0: 0, gz0: 1, baseCW: 6, baseCD: 15, stepDirX: 1 },
                { id: 'east_terraced', gx0: 11, gz0: 1, baseCW: 6, baseCD: 15, stepDirX: -1 }
            ];

            for (let w = 0; w < wingConfigs.length; w++) {
                const wc = wingConfigs[w];
                const bId = 'tech_' + info.gx + '_' + info.gz + '_' + wc.id;

                for (let t = 0; t < tiers; t++) {
                    // 每隔 3 層（10.8 單位）向內退縮 1 格（4.0 單位），100% 落在下層實體範圍內
                    const cw = Math.max(3, wc.baseCW - t);
                    const cd = Math.max(7, wc.baseCD - t * 2);
                    const gx0 = wc.stepDirX > 0 ? wc.gx0 : (wc.gx0 + t);
                    const gz0 = wc.gz0 + t;

                    const curMinX = lotMinX + gx0 * M;
                    const curMinZ = lotMinZ + gz0 * M;
                    const curW = cw * M;
                    const curD = cd * M;

                    for (let lf = 0; lf < 3; lf++) {
                        const absFloor = t * 3 + lf;
                        const fY = absFloor * floorH;

                        // 樓板
                        batch.add('floor_slab', unitBox, materials.concrete, curMinX + curW * 0.5, fY - 0.15, curMinZ + curD * 0.5, curW, 0.3, curD, 0, 0);
                        this._registerLogicalCollider({
                            id: bId + '_slab_f' + absFloor, kind: 'building_floor',
                            x: curMinX + curW * 0.5, z: curMinZ + curD * 0.5, width: curW, height: 0.3, depth: curD, baseY: fY - 0.3
                        });

                        // 標準 4.0×3.6 門窗立面（1F 與每層退台露台出口設標準門洞）
                        this._emitModularFloorPerimeter({
                            idPrefix: bId + '_f' + absFloor,
                            minX: curMinX, minZ: curMinZ, cellsX: cw, cellsZ: cd,
                            baseY: fY, floorH: floorH, wallMat: materials.lightArchitectural,
                            frameMat: materials.steelDark, glassMat: materials.windowGlass,
                            hasDoors: lf === 0, windowStyle: 'standard', batch: batch
                        });
                    }

                    // 退台後露出的下層屋頂自動鋪設防滑地磚與 1.1m 高鋼化玻璃護欄（露天戰術露台）
                    const roofY = (t + 1) * 3 * floorH;
                    batch.add('floor_slab', unitBox, materials.concrete, curMinX + curW * 0.5, roofY - 0.15, curMinZ + curD * 0.5, curW, 0.3, curD, 0, 0);
                    this._registerLogicalCollider({
                        id: bId + '_terrace_t' + t, kind: 'tactical_terrace',
                        x: curMinX + curW * 0.5, z: curMinZ + curD * 0.5, width: curW, height: 0.3, depth: curD, baseY: roofY - 0.3
                    });

                    const railH = ARCHITECT_CONSTRAINTS.glassRailHeight; // 1.1
                    batch.add('terrace_glass_rail', unitBox, materials.windowGlass, curMinX + curW * 0.5, roofY + railH * 0.5, curMinZ + 0.15, curW, railH, 0.16, 0, 0);
                    batch.add('terrace_glass_rail', unitBox, materials.windowGlass, curMinX + curW * 0.5, roofY + railH * 0.5, curMinZ + curD - 0.15, curW, railH, 0.16, 0, 0);
                    batch.add('terrace_glass_rail', unitBox, materials.windowGlass, curMinX + 0.15, roofY + railH * 0.5, curMinZ + curD * 0.5, 0.16, railH, curD, 0, 0);
                    batch.add('terrace_glass_rail', unitBox, materials.windowGlass, curMinX + curW - 0.15, roofY + railH * 0.5, curMinZ + curD * 0.5, 0.16, railH, curD, 0, 0);
                }

                // 垂直貫通核心筒（位於未內縮側，貫通全部樓層）
                const coreGX = wc.stepDirX > 0 ? wc.gx0 : (wc.gx0 + wc.baseCW - 2);
                this._emitVerticalCore(bId, lotMinX + coreGX * M, lotMinZ + 4 * M, tiers * 3, floorH, materials, batch);
            }

            // 中庭地面設施：花崗岩花壇、15° 地下車庫坡道、玻璃採光井
            batch.add('granite_planter', unitBox, materials.darkConcrete, info.cx, 0.45, info.cz - 16, 8.0, 0.6, 4.0, 0, 0);
            batch.add('greenery_bed', unitBox, materials.greenery, info.cx, 0.85, info.cz - 16, 7.2, 0.4, 3.2, 0, 0);
            batch.add('skylight_dome', unitBox, materials.windowGlass, info.cx, 0.65, info.cz + 16, 8.0, 0.9, 6.0, 0, 0);
        }

        // ====================================================================
        // 4. 臨海自動化貨櫃港口與工業倉儲區（約 70 區塊，西側 Grid）
        // ====================================================================

        _buildContainerPortBlock(info, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const isWharfContainerBlock = (info.gx <= 1) || (info.gz % 2 === 0);

            if (isWharfContainerBlock) {
                // 1. 標準化 ISO 40 呎貨櫃陣列（長 12.0 × 寬 2.4 × 高 2.6，每排預留精確 3.2 單位寬戰術通道，垂直堆疊最多 4 層）
                const cW = 2.4;
                const cH = 2.6;
                const cD = 12.0;
                const aisleW = 3.2;
                const pitchX = cW + aisleW; // 5.6 單位（2.4m 貨櫃 + 3.2m 戰術通道）

                const startX = info.cx - 33.6;
                const rowZOffsets = [-24.0, -8.0, 8.0, 24.0]; // 4 排南北向貨櫃列，中間留出橫向戰術穿插通道

                for (let col = 0; col < 13; col++) {
                    const cx = startX + col * pitchX;
                    for (let r = 0; r < rowZOffsets.length; r++) {
                        const cz = info.cz + rowZOffsets[r];
                        const hVal = hash2D(info.gx * 13 + col, info.gz * 7 + r);
                        if (hVal < 0.14) continue; // 留出局部裝卸空位形成交火口袋

                        const tiers = 1 + Math.floor(hVal * 4); // 1 ~ 4 層堆疊
                        for (let t = 0; t < tiers; t++) {
                            const colorHex = CONTAINER_PALETTE[(col + r + t + info.gx) % CONTAINER_PALETTE.length];
                            batch.add(
                                'iso_40ft_container',
                                unitBox,
                                materials.containerMetal,
                                cx,
                                t * cH + cH * 0.5,
                                cz,
                                cW,
                                cH,
                                cD,
                                0,
                                0,
                                colorHex
                            );
                        }

                        // 整疊貨櫃註冊單一合併 AABB 碰撞盒（大幅減少空間網格條目並支持頂面行走）
                        this._registerLogicalCollider({
                            id: 'port_stack_' + info.gx + '_' + info.gz + '_' + col + '_' + r,
                            kind: 'container_stack',
                            x: cx,
                            z: cz,
                            width: cW,
                            height: tiers * cH,
                            depth: cD,
                            baseY: 0,
                            surfaceType: 'metal'
                        });
                    }
                }

                // 2. 橫跨軌道（軌距 24 單位）的藍色門式起重機（龍門吊）與可攀爬狙擊平台
                if ((info.gx + info.gz) % 2 === 0) {
                    const gauge = 24.0; // 精準 24 單位軌距
                    const deckY = 13.6; // 高於 4 層貨櫃（10.4m），成為制高狙擊點
                    const craneX = info.cx;
                    const craneZ = info.cz;

                    // 四根門式支腿（沿 X = craneX ± 12.0 軌道落地）
                    const legOffsets = [
                        [-gauge * 0.5, -6.0],
                        [gauge * 0.5, -6.0],
                        [-gauge * 0.5, 6.0],
                        [gauge * 0.5, 6.0]
                    ];
                    for (let l = 0; l < legOffsets.length; l++) {
                        batch.add('gantry_leg', unitBox, materials.gantryBlue, craneX + legOffsets[l][0], deckY * 0.5, craneZ + legOffsets[l][1], 1.1, deckY, 1.1, 0, 0);
                        this._registerLogicalCollider({
                            id: 'gantry_leg_' + info.gx + '_' + info.gz + '_' + l,
                            kind: 'gantry_leg',
                            x: craneX + legOffsets[l][0],
                            z: craneZ + legOffsets[l][1],
                            width: 1.1, height: deckY, depth: 1.1, baseY: 0, surfaceType: 'steel'
                        });
                    }

                    // 龍門吊頂部跨軌主梁與可行走狙擊天橋（跨度 30m × 寬 4.2m）
                    this._addStructuralBox({
                        id: 'gantry_deck_' + info.gx + '_' + info.gz,
                        kind: 'gantry_sniper_deck',
                        x: craneX, z: craneZ, width: 30.0, height: 0.65, depth: 4.2,
                        yOffset: deckY - 0.65, useAbsoluteY: true,
                        material: materials.gantryBlue, surfaceType: 'steel'
                    });

                    // 兩側 1.1m 安全護欄（提供狙擊掩體）
                    this._addStructuralBox({
                        id: 'gantry_rail_n_' + info.gx + '_' + info.gz,
                        kind: 'gantry_rail',
                        x: craneX, z: craneZ - 1.95, width: 30.0, height: 1.1, depth: 0.25,
                        yOffset: deckY, useAbsoluteY: true,
                        material: materials.hazardYellow, surfaceType: 'steel'
                    });
                    this._addStructuralBox({
                        id: 'gantry_rail_s_' + info.gx + '_' + info.gz,
                        kind: 'gantry_rail',
                        x: craneX, z: craneZ + 1.95, width: 30.0, height: 1.1, depth: 0.25,
                        yOffset: deckY, useAbsoluteY: true,
                        material: materials.hazardYellow, surfaceType: 'steel'
                    });

                    // 登吊鋼梯（連通地面與 y = 13.6 狙擊平台）
                    this._addWalkableRampStairs({
                        id: 'gantry_stair_' + info.gx + '_' + info.gz,
                        startX: craneX - 14.5, endX: craneX - 11.5,
                        startZ: craneZ + 18.0, endZ: craneZ + 2.0,
                        startY: 0.0, endY: deckY, width: 1.6, steps: 28,
                        material: materials.hazardYellow, batchKey: 'gantry_steps', surfaceType: 'steel'
                    }, batch);
                }
            } else {
                // 3. 內側重工業鋼結構倉庫（佔地 60 × 40 單位雙坡屋頂彩鋼廠房 + 內部工字鋼立柱 + 二層鋼格柵維修天橋）
                const wW = 60.0;
                const wD = 40.0;
                const wallH = 10.8;
                const cx = info.cx;
                const cz = info.cz;
                const whId = 'warehouse_' + info.gx + '_' + info.gz;

                // 四周彩鋼外牆（南北山牆中心預留 6.0m 寬 × 4.8m 高標準捲簾大門開口）
                const sideWallW = (wW - 6.0) * 0.5; // 27.0
                const walls = [
                    { id: whId + '_n_w', x: cx - 16.5, z: cz - 20.0, w: sideWallW, h: wallH, d: 0.45 },
                    { id: whId + '_n_e', x: cx + 16.5, z: cz - 20.0, w: sideWallW, h: wallH, d: 0.45 },
                    { id: whId + '_n_top', x: cx, z: cz - 20.0, w: 6.0, h: wallH - 4.8, d: 0.45, y0: 4.8 },
                    { id: whId + '_s_w', x: cx - 16.5, z: cz + 20.0, w: sideWallW, h: wallH, d: 0.45 },
                    { id: whId + '_s_e', x: cx + 16.5, z: cz + 20.0, w: sideWallW, h: wallH, d: 0.45 },
                    { id: whId + '_s_top', x: cx, z: cz + 20.0, w: 6.0, h: wallH - 4.8, d: 0.45, y0: 4.8 },
                    { id: whId + '_w', x: cx - 30.0, z: cz, w: 0.45, h: wallH, d: wD },
                    { id: whId + '_e', x: cx + 30.0, z: cz, w: 0.45, h: wallH, d: wD }
                ];
                for (let i = 0; i < walls.length; i++) {
                    const wl = walls[i];
                    const by = wl.y0 || 0;
                    batch.add('warehouse_wall', unitBox, materials.warehouseMetal, wl.x, by + wl.h * 0.5, wl.z, wl.w, wl.h, wl.d, 0, 0);
                    this._registerLogicalCollider({
                        id: wl.id, kind: 'warehouse_wall', x: wl.x, z: wl.z, width: wl.w, height: wl.h, depth: wl.d, baseY: by, surfaceType: 'metal'
                    });
                }

                // 雙坡屋頂彩鋼板（傾角 ±0.16 rad）
                batch.add('warehouse_roof', unitBox, materials.warehouseMetal, cx, wallH + 1.5, cz - 10.2, wW + 1.2, 0.35, 20.8, 0, -0.16);
                batch.add('warehouse_roof', unitBox, materials.warehouseMetal, cx, wallH + 1.5, cz + 10.2, wW + 1.2, 0.35, 20.8, 0, 0.16);

                // 內部工字鋼立柱陣列
                for (let px = -24; px <= 24; px += 12) {
                    batch.add('warehouse_ibeam', unitBox, materials.steelDark, cx + px, wallH * 0.5, cz - 12, 0.6, wallH, 0.6, 0, 0);
                    batch.add('warehouse_ibeam', unitBox, materials.steelDark, cx + px, wallH * 0.5, cz + 12, 0.6, wallH, 0.6, 0, 0);
                }

                // 二層鋼格柵維修天橋（y = 5.4m，沿北側內壁貫通東西）＋ 登橋鋼梯
                this._addStructuralBox({
                    id: whId + '_catwalk',
                    kind: 'warehouse_catwalk',
                    x: cx, z: cz - 17.5, width: 56.0, height: 0.35, depth: 3.2,
                    yOffset: 5.05, useAbsoluteY: true, material: materials.steelDark, surfaceType: 'steel'
                });
                this._addWalkableRampStairs({
                    id: whId + '_catwalk_stair',
                    startX: cx - 26.0, endX: cx - 16.0,
                    startZ: cz - 17.5, endZ: cz - 17.5,
                    startY: 0.0, endY: 5.4, width: 1.8, steps: 18,
                    material: materials.hazardYellow, batchKey: 'gantry_steps', surfaceType: 'steel'
                }, batch);
            }
        }

        // ====================================================================
        // 6. 市政中心廣場節點（八角形乾涸噴水池、防爆沙包工事、野戰醫療帳篷、軍事路障）
        // ====================================================================

        _buildCivicCenterPlazaBlock(info, materials, batch) {
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const cx = info.cx;
            const cz = info.cz;
            const pId = 'plaza_' + info.gx + '_' + info.gz;

            // 1. 中央八角形乾涸噴水池（外徑 18m，石材池壁高 0.9m + 中央碑座）
            for (let s = 0; s < 8; s++) {
                const ang = (s * Math.PI) / 4;
                const rx = cx + Math.sin(ang) * 9.0;
                const rz = cz + Math.cos(ang) * 9.0;
                batch.add('plaza_fountain_rim', unitBox, materials.lightArchitectural, rx, 0.45, rz, 7.6, 0.9, 1.1, ang, 0);
                const aabb = computeRotatedAABB(rx, 0, rz, 7.6, 0.9, 1.1, ang, 0);
                this._registerLogicalCollider({
                    id: pId + '_fountain_' + s, kind: 'fountain_wall',
                    x: rx, z: rz, width: 7.6, height: 0.9, depth: 1.1, baseY: 0, aabb: aabb
                });
            }
            batch.add('plaza_fountain_core', unitBox, materials.concrete, cx, 1.2, cz, 3.2, 2.4, 3.2, 0, 0);

            // 2. 四向戰時防爆沙包工事（L 型掩體，高 1.15m）
            const sbOffsets = [
                [-16, -16], [16, -16], [-16, 16], [16, 16]
            ];
            for (let b = 0; b < sbOffsets.length; b++) {
                const sx = cx + sbOffsets[b][0];
                const sz = cz + sbOffsets[b][1];
                batch.add('sandbag_bunker', unitBox, materials.sandbag, sx, 0.58, sz, 6.4, 1.16, 1.1, 0, 0);
                batch.add('sandbag_bunker', unitBox, materials.sandbag, sx, 0.58, sz + 2.6, 1.1, 1.16, 5.2, 0, 0);
                this._registerLogicalCollider({
                    id: pId + '_sandbag_' + b, kind: 'sandbag_cover',
                    x: sx, z: sz, width: 6.4, height: 1.16, depth: 1.1, baseY: 0
                });
            }

            // 3. 臨時野戰醫療帳篷（兩座對稱帆布帳篷，10 × 6 × 3.4 單位）
            const tentOffsets = [-24, 24];
            for (let t = 0; t < tentOffsets.length; t++) {
                const tx = cx + tentOffsets[t];
                const tz = cz;
                // 四角鋼架支柱
                batch.add('tent_pole', unitBox, materials.steelDark, tx - 4.6, 1.6, tz - 2.6, 0.25, 3.2, 0.25, 0, 0);
                batch.add('tent_pole', unitBox, materials.steelDark, tx + 4.6, 1.6, tz - 2.6, 0.25, 3.2, 0.25, 0, 0);
                batch.add('tent_pole', unitBox, materials.steelDark, tx - 4.6, 1.6, tz + 2.6, 0.25, 3.2, 0.25, 0, 0);
                batch.add('tent_pole', unitBox, materials.steelDark, tx + 4.6, 1.6, tz + 2.6, 0.25, 3.2, 0.25, 0, 0);
                // 雙坡帆布帳頂
                batch.add('tent_roof', unitBox, materials.tentCanvas, tx, 3.4, tz - 1.5, 10.2, 0.18, 3.4, 0, -0.22);
                batch.add('tent_roof', unitBox, materials.tentCanvas, tx, 3.4, tz + 1.5, 10.2, 0.18, 3.4, 0, 0.22);
            }

            // 4. 標準化軍事路障（紐澤西混凝土護欄陣列）
            batch.add('military_barricade', unitBox, materials.concrete, cx - 5.0, 0.55, cz - 32.0, 4.8, 1.1, 0.9, 0, 0);
            batch.add('military_barricade', unitBox, materials.concrete, cx + 5.0, 0.55, cz + 32.0, 4.8, 1.1, 0.9, 0, 0);
            this._registerLogicalCollider({ id: pId + '_bar_n', kind: 'barricade', x: cx - 5.0, z: cz - 32.0, width: 4.8, height: 1.1, depth: 0.9, baseY: 0 });
            this._registerLogicalCollider({ id: pId + '_bar_s', kind: 'barricade', x: cx + 5.0, z: cz + 32.0, width: 4.8, height: 1.1, depth: 0.9, baseY: 0 });
        }

        // ====================================================================
        // F. 西側海岸丘陵與對稱地下混凝土掩體隧道網（保留立體地下攻防縱深）
        // ====================================================================

        _buildWestPortHillsAndBunkerTunnels(materials, batch) {
            const THREE = global.THREE;
            const unitBox = (T) => new T.BoxGeometry(1, 1, 1);
            const wh = this.westHeightmap;

            // 生成西側丘陵網格（X ∈ [-1000, -700], Z ∈ [-1000, 1000]）
            const width = wh.maxX - wh.minX;
            const depth = wh.maxZ - wh.minZ;
            const segX = 60;
            const segZ = 200;

            const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
            geo.rotateX(-Math.PI * 0.5);
            const posAttr = geo.attributes.position;
            const centerX = (wh.minX + wh.maxX) * 0.5;

            for (let i = 0; i < posAttr.count; i++) {
                const wx = posAttr.getX(i) + centerX;
                const wz = posAttr.getZ(i);
                posAttr.setY(i, wh.sampleHeight(wx, wz));
            }
            geo.computeVertexNormals();
            this._disposables.push(geo);

            const hillMesh = new THREE.Mesh(geo, materials.darkConcrete);
            hillMesh.name = 'WestCoastalHillsTerrain';
            hillMesh.position.set(centerX, 0, 0);
            hillMesh.receiveShadow = true;
            this.rootGroup.add(hillMesh);

            // 對稱筆直地下混凝土隧道（3 條東西向隧道 Z = -450, 0, +450 ＋ 1 條南北主幹 X = -850）
            const floorY = wh.tunnelFloorY;   // -5.6
            const ceilY = wh.tunnelCeilingY;  // -1.2
            const clearH = ceilY - floorY;    // 4.4
            const innerW = 7.6;

            for (let i = 0; i < wh.tunnelZLines.length; i++) {
                const tz = wh.tunnelZLines[i];
                const spanX = wh.portalEastX - wh.portalWestX; // 240
                const midX = (wh.portalEastX + wh.portalWestX) * 0.5; // -850

                this._addStructuralBox({
                    id: 'west_tunnel_floor_' + i, kind: 'tunnel_floor',
                    x: midX, z: tz, width: spanX + 12, height: 0.6, depth: innerW + 2.4,
                    yOffset: floorY - 0.6, useAbsoluteY: true, material: materials.concrete
                });
                this._addStructuralBox({
                    id: 'west_tunnel_ceil_' + i, kind: 'tunnel_ceiling',
                    x: midX, z: tz, width: spanX + 4, height: 0.7, depth: innerW + 2.4,
                    yOffset: ceilY, useAbsoluteY: true, material: materials.darkConcrete
                });
                this._addStructuralBox({
                    id: 'west_tunnel_wall_n_' + i, kind: 'tunnel_wall',
                    x: midX, z: tz - (innerW * 0.5 + 0.6), width: spanX + 10, height: clearH, depth: 1.2,
                    yOffset: floorY, useAbsoluteY: true, material: materials.concrete
                });
                this._addStructuralBox({
                    id: 'west_tunnel_wall_s_' + i, kind: 'tunnel_wall',
                    x: midX, z: tz + (innerW * 0.5 + 0.6), width: spanX + 10, height: clearH, depth: 1.2,
                    yOffset: floorY, useAbsoluteY: true, material: materials.concrete
                });

                // 東西兩側地表斜坡入口
                this._addWalkableRampStairs({
                    id: 'west_tunnel_east_ramp_' + i,
                    startX: wh.portalEastX, endX: wh.portalEastX + 18,
                    startZ: tz, endZ: tz, startY: floorY, endY: 0.0,
                    width: innerW, steps: 20, material: materials.concrete, batchKey: 'tunnel_ramp_step'
                }, batch);
                this._addWalkableRampStairs({
                    id: 'west_tunnel_west_ramp_' + i,
                    startX: wh.portalWestX, endX: wh.portalWestX - 18,
                    startZ: tz, endZ: tz, startY: floorY, endY: 0.0,
                    width: innerW, steps: 20, material: materials.concrete, batchKey: 'tunnel_ramp_step'
                }, batch);
            }
        }

        // ====================================================================
        // 10. 完整保留：室內射擊靶場（firing_range）與經典殘破街道（warzone_ruined_street_legacy）
        // ====================================================================

        _buildWarzoneRuinedStreet() {
            const THREE = global.THREE;
            this.buildings = [];
            this.spatialGrid.clear();

            const ruinTex = createRuinedConcreteTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const concreteMat = new THREE.MeshStandardMaterial({
                color: 0x6b7179,
                map: ruinTex,
                roughness: 0.88,
                metalness: 0.08
            });

            const darkRubbleMat = new THREE.MeshStandardMaterial({
                color: 0x3f4348,
                map: wallTex,
                roughness: 0.92,
                metalness: 0.14
            });

            const rebarMat = new THREE.MeshStandardMaterial({
                color: 0x5a3828,
                roughness: 0.72,
                metalness: 0.75
            });

            const darkWindowMat = new THREE.MeshStandardMaterial({
                color: 0x121518,
                roughness: 0.35,
                metalness: 0.4
            });

            this._disposables.push(concreteMat, darkRubbleMat, rebarMat, darkWindowMat);

            const rebarGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.05, 6);
            const rubbleGeo = new THREE.DodecahedronGeometry(0.45, 0);
            const windowGeo = new THREE.BoxGeometry(1.35, 1.1, 0.25);
            this._disposables.push(rebarGeo, rubbleGeo, windowGeo);

            for (let i = 0; i < WARZONE_STREET_BUILDINGS.length; i++) {
                const def = WARZONE_STREET_BUILDINGS[i];
                const groundY = this._getGroundHeight(def.x, def.z);
                const baseY = groundY - 0.06;

                const group = new THREE.Group();
                group.name = def.id;
                group.position.set(def.x, baseY, def.z);
                group.rotation.y = def.rotationY || 0;

                const bodyGeo = new THREE.BoxGeometry(def.width, def.height, def.depth);
                this._disposables.push(bodyGeo);
                const bodyMesh = new THREE.Mesh(bodyGeo, concreteMat);
                bodyMesh.position.set(0, def.height * 0.5, 0);
                bodyMesh.castShadow = true;
                bodyMesh.receiveShadow = true;
                group.add(bodyMesh);

                if (def.kind === 'ruined_building') {
                    const rows = Math.max(1, Math.floor((def.height - 1.5) / 2.4));
                    const cols = Math.max(1, Math.floor((def.depth - 2.0) / 3.0));
                    const facingSign = def.x < 0 ? 1 : -1;

                    for (let r = 0; r < rows; r++) {
                        for (let c = 0; c < cols; c++) {
                            if ((r + c) % 3 === 0) continue;
                            const winMesh = new THREE.Mesh(windowGeo, darkWindowMat);
                            winMesh.rotation.y = Math.PI * 0.5;
                            winMesh.position.set(
                                facingSign * (def.width * 0.5 + 0.04),
                                1.9 + r * 2.3,
                                -def.depth * 0.35 + c * 2.8
                            );
                            group.add(winMesh);
                        }
                    }
                }

                if (def.damagedTop) {
                    const rubbleCount = def.kind === 'barricade' ? 3 : 6;
                    for (let k = 0; k < rubbleCount; k++) {
                        const rx = (((k * 37 + i * 13) % 100) / 100 - 0.5) * (def.width * 0.72);
                        const rz = (((k * 53 + i * 29) % 100) / 100 - 0.5) * (def.depth * 0.72);

                        const piece = new THREE.Mesh(rubbleGeo, darkRubbleMat);
                        const sc = 0.65 + ((k + i) % 4) * 0.25;
                        piece.scale.set(sc, sc * 0.75, sc);
                        piece.position.set(rx, def.height + 0.14, rz);
                        piece.rotation.set(k * 0.5, k * 0.9, k * 0.3);
                        piece.castShadow = true;
                        group.add(piece);
                    }
                }

                if (def.hasRebar) {
                    const barCount = def.kind === 'barricade' ? 2 : 5;
                    for (let b = 0; b < barCount; b++) {
                        const bx = (((b * 47 + i * 17) % 100) / 100 - 0.5) * (def.width * 0.65);
                        const bz = (((b * 61 + i * 23) % 100) / 100 - 0.5) * (def.depth * 0.65);
                        const bar = new THREE.Mesh(rebarGeo, rebarMat);
                        bar.position.set(bx, def.height + 0.35, bz);
                        bar.rotation.set(
                            (((b + i) % 3) - 1) * 0.22,
                            b * 0.7,
                            (((b * 2 + i) % 3) - 1) * 0.24
                        );
                        group.add(bar);
                    }
                }

                this.rootGroup.add(group);

                const aabb = computeRotatedAABB(
                    def.x,
                    baseY,
                    def.z,
                    def.width,
                    def.height,
                    def.depth,
                    def.rotationY || 0,
                    0
                );

                const entry = {
                    id: def.id,
                    kind: def.kind,
                    position: { x: def.x, y: baseY, z: def.z },
                    height: def.height,
                    surfaceType: def.surfaceType || 'concrete',
                    blocksMovement: true,
                    blocksBullets: true,
                    aabb: aabb,
                    group: group
                };
                this.buildings.push(entry);
                this.spatialGrid.insert(entry);
            }
        }

        /**
         * 室內射擊靶場（firing_range）—— 100% 完整保留所有結構、隔音錐、靶道防彈隔間與天花擋彈板
         */
        _buildIndoorRangeStructure() {
            const THREE = global.THREE;
            this.buildings = [];
            this.spatialGrid.clear();

            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const outerWallMat = new THREE.MeshStandardMaterial({
                color: 0x22262c,
                map: wallTex,
                roughness: 0.68,
                metalness: 0.35
            });

            const acousticFoamMat = new THREE.MeshStandardMaterial({
                color: 0x3a3f46,
                map: foamTex,
                roughness: 0.92,
                metalness: 0.05
            });

            const pyramidTipMat = new THREE.MeshStandardMaterial({
                color: 0x4b5159,
                roughness: 0.88,
                metalness: 0.08
            });

            const armorSteelMat = new THREE.MeshStandardMaterial({
                color: 0x181b1f,
                roughness: 0.36,
                metalness: 0.88
            });

            const bulletGlassMat = new THREE.MeshPhysicalMaterial({
                color: 0x8fb5c2,
                transparent: true,
                opacity: 0.24,
                roughness: 0.08,
                metalness: 0.05,
                reflectivity: 0.9,
                depthWrite: false
            });

            const ductMat = new THREE.MeshStandardMaterial({
                color: 0x464d56,
                roughness: 0.44,
                metalness: 0.82
            });

            const baffleMat = new THREE.MeshStandardMaterial({
                color: 0x2b3037,
                roughness: 0.42,
                metalness: 0.84
            });

            const redBeaconMat = new THREE.MeshBasicMaterial({
                color: 0xff1e26
            });

            this._disposables.push(
                outerWallMat,
                acousticFoamMat,
                pyramidTipMat,
                armorSteelMat,
                bulletGlassMat,
                ductMat,
                baffleMat,
                redBeaconMat
            );

            const hw = RANGE_DIMENSIONS.halfWidth;
            const wh = RANGE_DIMENSIONS.wallHeight;
            const frontZ = RANGE_DIMENSIONS.frontZ;
            const backZ = RANGE_DIMENSIONS.backZ;
            const rangeLength = frontZ - backZ;
            const centerZ = (frontZ + backZ) * 0.5;

            this._addStructuralBox({
                id: 'range_wall_west',
                kind: 'wall',
                x: -hw,
                z: centerZ,
                width: 0.6,
                height: wh,
                depth: rangeLength + 1.2,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_wall_east',
                kind: 'wall',
                x: hw,
                z: centerZ,
                width: 0.6,
                height: wh,
                depth: rangeLength + 1.2,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_backstop_wall',
                kind: 'backstop',
                x: 0,
                z: backZ,
                width: hw * 2,
                height: wh,
                depth: 1.2,
                material: armorSteelMat,
                surfaceType: 'steel'
            });

            this._addStructuralBox({
                id: 'range_rear_wall',
                kind: 'wall',
                x: 0,
                z: frontZ + 4.5,
                width: hw * 2 + 1.2,
                height: wh,
                depth: 0.6,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_ceiling_slab',
                kind: 'ceiling',
                x: 0,
                z: centerZ,
                width: hw * 2 + 1.2,
                height: 0.5,
                depth: rangeLength + 6.0,
                yOffset: wh,
                material: outerWallMat,
                castShadow: false,
                blocksMovement: false
            });

            const foamSegCount = 12;
            const segDepth = (rangeLength - 4.0) / foamSegCount;
            const pyramidGeo = new THREE.ConeGeometry(0.36, 0.28, 4);
            pyramidGeo.rotateY(Math.PI * 0.25);
            this._disposables.push(pyramidGeo);

            for (let i = 0; i < foamSegCount; i++) {
                const zPos = backZ + 2.5 + (i + 0.5) * segDepth;

                this._addStructuralBox({
                    id: 'acoustic_panel_w_' + i,
                    kind: 'acoustic_wall',
                    x: -hw + 0.42,
                    z: zPos,
                    width: 0.24,
                    height: 3.6,
                    depth: segDepth - 0.06,
                    yOffset: 0.8,
                    material: acousticFoamMat,
                    surfaceType: 'foam',
                    blocksMovement: false
                });

                this._addStructuralBox({
                    id: 'acoustic_panel_e_' + i,
                    kind: 'acoustic_wall',
                    x: hw - 0.42,
                    z: zPos,
                    width: 0.24,
                    height: 3.6,
                    depth: segDepth - 0.06,
                    yOffset: 0.8,
                    material: acousticFoamMat,
                    surfaceType: 'foam',
                    blocksMovement: false
                });

                for (let py = 0; py < 4; py++) {
                    const yCone = 1.35 + py * 0.82;

                    const westCone = new THREE.Mesh(pyramidGeo, pyramidTipMat);
                    westCone.rotation.z = -Math.PI * 0.5;
                    westCone.position.set(-hw + 0.64, yCone, zPos);
                    this.rootGroup.add(westCone);

                    const eastCone = new THREE.Mesh(pyramidGeo, pyramidTipMat);
                    eastCone.rotation.z = Math.PI * 0.5;
                    eastCone.position.set(hw - 0.64, yCone, zPos);
                    this.rootGroup.add(eastCone);
                }
            }

            const dividerX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < dividerX.length; i++) {
                const dx = dividerX[i];

                this._addStructuralBox({
                    id: 'booth_armor_lower_' + i,
                    kind: 'booth_divider',
                    x: dx,
                    z: 8.4,
                    width: 0.16,
                    height: 1.25,
                    depth: 2.3,
                    material: armorSteelMat,
                    surfaceType: 'steel'
                });

                this._addStructuralBox({
                    id: 'booth_armor_post_' + i,
                    kind: 'booth_divider',
                    x: dx,
                    z: 7.35,
                    width: 0.18,
                    height: 2.45,
                    depth: 0.22,
                    material: armorSteelMat,
                    surfaceType: 'steel'
                });

                this._addStructuralBox({
                    id: 'booth_glass_upper_' + i,
                    kind: 'booth_glass',
                    x: dx,
                    z: 8.4,
                    width: 0.05,
                    height: 1.15,
                    depth: 2.1,
                    yOffset: 1.25,
                    material: bulletGlassMat,
                    surfaceType: 'glass',
                    castShadow: false,
                    blocksBullets: false
                });
            }

            const ductX = [-5.5, 5.5];
            for (let d = 0; d < ductX.length; d++) {
                this._addStructuralBox({
                    id: 'ceiling_vent_duct_' + d,
                    kind: 'vent_duct',
                    x: ductX[d],
                    z: centerZ,
                    width: 1.15,
                    height: 0.68,
                    depth: rangeLength - 2.0,
                    yOffset: wh - 0.72,
                    material: ductMat,
                    surfaceType: 'metal',
                    blocksMovement: false,
                    blocksBullets: false
                });
            }

            const baffleZList = [-36.0, -25.0, -14.0, -3.0];
            for (let b = 0; b < baffleZList.length; b++) {
                this._addStructuralBox({
                    id: 'ceiling_ricochet_baffle_' + b,
                    kind: 'baffle',
                    x: 0,
                    z: baffleZList[b],
                    width: hw * 2 - 1.2,
                    height: 0.14,
                    depth: 1.35,
                    yOffset: wh - 1.25,
                    rotX: -0.34,
                    material: baffleMat,
                    surfaceType: 'steel',
                    blocksMovement: false
                });
            }

            const beaconPositions = [
                { x: -8.5, y: 4.8, z: backZ + 0.68 },
                { x: 0.0, y: 5.1, z: backZ + 0.68 },
                { x: 8.5, y: 4.8, z: backZ + 0.68 }
            ];
            const beaconGeo = new THREE.BoxGeometry(0.28, 0.12, 0.08);
            this._disposables.push(beaconGeo);

            for (let r = 0; r < beaconPositions.length; r++) {
                const bp = beaconPositions[r];
                const beaconMesh = new THREE.Mesh(beaconGeo, redBeaconMat);
                beaconMesh.name = 'RangeRedSafetyBeacon_' + r;
                beaconMesh.position.set(bp.x, bp.y, bp.z);
                this.rootGroup.add(beaconMesh);
            }
        }

        // ====================================================================
        // 11. 物理碰撞註冊、空間查詢與出生點 API
        // ====================================================================

        _registerColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') {
                return;
            }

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
            const r = radius > 0 ? radius : 10;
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
            // 2000 × 2000 都市戰場中央【蒼穹通訊塔與環形金融中心】南側中庭入口廣場（面向雙子塔與中庭環廊）
            return { x: 0.0, y: 0.05, z: 86.0 };
        }

        getEnemySpawnCandidates() {
            if (this.currentMapId === 'firing_range') {
                const lanes = this.getShootingLanes();
                return lanes.map((l) => ({
                    x: clamp(l.x, -9.5, 9.5),
                    y: this._getGroundHeight(l.x, -22.0),
                    z: -22.0
                }));
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                const legacySpawns = [
                    { x: -6.2, z: -24.0 },
                    { x: 0.0, z: -26.0 },
                    { x: 6.2, z: -24.0 },
                    { x: -7.5, z: -12.0 },
                    { x: 7.5, z: -12.0 },
                    { x: -5.5, z: 4.0 },
                    { x: 5.5, z: 4.0 },
                    { x: 0.0, z: -18.0 }
                ];
                return legacySpawns.map((pt) => ({
                    x: pt.x,
                    y: this._getGroundHeight(pt.x, pt.z),
                    z: pt.z
                }));
            }

            // 涵蓋七大都市分區、高空連廊、高架橋與地下掩體的戰術部署候選點
            const urbanSpawns = [
                // 0. 中央地標【蒼穹通訊塔與環形金融中心】環廊與高空連廊
                { x: -48.0, y: 0.45, z: -24.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 48.0,  y: 0.45, z: -24.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0,   y: 4.05, z: -52.0, sector: DISTRICT_TYPES.CORE_LANDMARK },
                { x: 0.0,   y: 54.6, z: 0.0,   sector: DISTRICT_TYPES.CORE_LANDMARK },
                // 1. 摩天商業金融區
                { x: -200.0, y: 0.04, z: -100.0, sector: DISTRICT_TYPES.FINANCIAL_CBD },
                { x: 200.0,  y: 0.04, z: -100.0, sector: DISTRICT_TYPES.FINANCIAL_CBD },
                { x: -200.0, y: 0.04, z: 200.0,  sector: DISTRICT_TYPES.FINANCIAL_CBD },
                { x: 200.0,  y: 0.04, z: 200.0,  sector: DISTRICT_TYPES.FINANCIAL_CBD },
                // 2. 高密度商住混合區（十字內巷）
                { x: 450.0,  y: 0.18, z: 250.0,  sector: DISTRICT_TYPES.MIXED_COMMERCIAL },
                { x: 650.0,  y: 0.18, z: 350.0,  sector: DISTRICT_TYPES.MIXED_COMMERCIAL },
                { x: 250.0,  y: 0.18, z: 650.0,  sector: DISTRICT_TYPES.MIXED_COMMERCIAL },
                // 3. 現代科技園區與退台式公寓（中庭與露台）
                { x: -150.0, y: 0.14, z: -650.0, sector: DISTRICT_TYPES.TECH_TERRACED },
                { x: 150.0,  y: 0.14, z: -650.0, sector: DISTRICT_TYPES.TECH_TERRACED },
                // 4. 臨海自動化貨櫃港口、龍門吊與地下混凝土隧道
                { x: -750.0, y: 0.14, z: -150.0, sector: DISTRICT_TYPES.CONTAINER_PORT },
                { x: -750.0, y: 13.6, z: -150.0, sector: DISTRICT_TYPES.CONTAINER_PORT },
                { x: -850.0, y: -5.55, z: 0.0,   sector: 'west_underground_tunnel' },
                // 5. 都市高架橋快速路（y = 10.8m）
                { x: -500.0, y: 10.85, z: -150.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                { x: 500.0,  y: 10.85, z: -150.0, sector: DISTRICT_TYPES.VIADUCT_CORRIDOR },
                // 6. 市政中心廣場
                { x: 0.0,    y: 0.14, z: -250.0, sector: DISTRICT_TYPES.CIVIC_PLAZA },
                { x: 0.0,    y: 0.14, z: 250.0,  sector: DISTRICT_TYPES.CIVIC_PLAZA }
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
                if (d && typeof d.dispose === 'function') {
                    d.dispose();
                }
            }
            this._disposables = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }

            if (this._hasAppliedFog && this.scene) {
                this.scene.fog = this._savedSceneFog !== undefined ? this._savedSceneFog : null;
                this._hasAppliedFog = false;
            }

            this.rootGroup = null;
            this.buildings = [];
            this._blockRegistry = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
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
