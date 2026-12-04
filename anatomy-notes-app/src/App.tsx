import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import {
  AnatomyNote,
  BrushColor,
  CATEGORY_CN,
  DB_MUSCLE_TO_MESHES,
  EQUIPMENT_CN,
  FreeExerciseItem,
  getMuscleCn,
  INITIAL_NOTES,
  matchPrefix,
  MUSCLE_GROUP_CN,
  PinTag,
} from './notesData';

type ToolMode = 'orbit' | 'pin' | BrushColor | 'erase';
type SheetState = 'collapsed' | 'half' | 'expanded';

type MeshEntry = {
  mesh: THREE.Mesh;
  category: 'muscle' | 'skeleton' | 'other';
  origMat: THREE.Material | THREE.Material[];
};

const BRUSH_STYLE: Record<BrushColor, { color: number; emissive: number; label: string; dot: string; bgSoft: string }> = {
  primary: { color: 0xff3b5c, emissive: 0xc81e3d, label: '主发力', dot: '#ff3b5c', bgSoft: 'rgba(255,59,92,0.12)' },
  stretch: { color: 0x0ea5e9, emissive: 0x0369a1, label: '牵拉感', dot: '#0ea5e9', bgSoft: 'rgba(14,165,233,0.12)' },
  comp: { color: 0xf59e0b, emissive: 0xb45309, label: '代偿点', dot: '#f59e0b', bgSoft: 'rgba(245,158,11,0.14)' },
};

const STORAGE_KEY = 'suti_anatomy_notes_v4';
const LEGACY_STORAGE_KEY = 'suti_anatomy_notes_v3';

function loadInitialNotes(): AnatomyNote[] {
  try {
    const savedV4 = localStorage.getItem(STORAGE_KEY);
    if (savedV4) return JSON.parse(savedV4);
    const savedV3 = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (savedV3) return JSON.parse(savedV3);
  } catch {
    // ignore storage errors
  }
  return INITIAL_NOTES;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshesRef = useRef<MeshEntry[]>([]);
  const camGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  // 60fps direct DOM refs for 3D callout pin projections (no React re-render per frame)
  const pinGroupRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pinLineRefs = useRef<Record<string, SVGPathElement | null>>({});
  const pinCardRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [notes, setNotes] = useState<AnatomyNote[]>(loadInitialNotes);
  const [activeNoteId, setActiveNoteId] = useState<string>(() => notes[0]?.id || 'rdl');
  const [tool, setTool] = useState<ToolMode>('primary');
  const [sheet, setSheet] = useState<SheetState>('half');
  const [showMuscles, setShowMuscles] = useState(true);
  const [showPins, setShowPins] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadPct, setLoadPct] = useState(0);
  const [tappedMuscle, setTappedMuscle] = useState<string | null>(null);

  // Real-time iOS bottom sheet drag state
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);
  const dragMetaRef = useRef<{
    active: boolean;
    startY: number;
    startH: number;
    lastY: number;
    lastT: number;
    vy: number;
    moved: boolean;
  }>({ active: false, startY: 0, startH: 0, lastY: 0, lastT: 0, vy: 0, moved: false });

  // Switcher & 876 Exercise DB Search
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [dbList, setDbList] = useState<FreeExerciseItem[]>([]);
  const [dbQuery, setDbQuery] = useState('');
  const [dbMuscleFilter, setDbMuscleFilter] = useState('all');
  const [newHackInput, setNewHackInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  // Pin Editor Modal (when adding or editing a Fig-4 style 3D callout tag)
  const [editingPin, setEditingPin] = useState<{
    id?: string;
    meshName: string;
    pos: [number, number, number];
    title: string;
    cue: string;
    role: BrushColor;
  } | null>(null);

  const activeNote = notes.find((n) => n.id === activeNoteId) || notes[0];
  const activePins = activeNote.pins || [];

  const toolRef = useRef<ToolMode>(tool);
  const activeNoteRef = useRef<AnatomyNote>(activeNote);
  const showPinsRef = useRef<boolean>(showPins);
  toolRef.current = tool;
  activeNoteRef.current = activeNote;
  showPinsRef.current = showPins;

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  const persistNotes = (next: AnatomyNote[]) => {
    setNotes(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const updateActiveNote = (patch: Partial<AnatomyNote>) => {
    persistNotes(notes.map((n) => (n.id === activeNote.id ? { ...n, ...patch, updatedAt: '刚刚' } : n)));
  };

  // Compute target pixel height for each sheet detent
  const getDetentPx = (state: SheetState) => {
    const vh = window.innerHeight || 800;
    if (state === 'collapsed') return 92;
    if (state === 'half') return Math.round(vh * 0.41);
    return Math.round(vh * 0.87);
  };

  const syncColors = () => {
    const note = activeNoteRef.current;
    const hasUserPaint = Object.keys(note.userPainted).length > 0;

    for (const entry of meshesRef.current) {
      if (entry.category !== 'muscle') continue;
      let role: BrushColor | null = null;

      if (hasUserPaint) {
        role = note.userPainted[entry.mesh.name] || null;
      } else {
        if (matchPrefix(entry.mesh.name, note.standardPrimary)) role = 'primary';
        else if (matchPrefix(entry.mesh.name, note.standardStretch)) role = 'stretch';
        else if (matchPrefix(entry.mesh.name, note.standardComp)) role = 'comp';
      }

      if (role) {
        const cfg = BRUSH_STYLE[role];
        entry.mesh.material = new THREE.MeshStandardMaterial({
          color: cfg.color,
          emissive: cfg.emissive,
          emissiveIntensity: 0.25,
          roughness: 0.42,
        });
      } else {
        entry.mesh.material = entry.origMat;
      }
    }
  };

  useEffect(() => {
    fetch('/data/exercises.json')
      .then((r) => r.json())
      .then((data: FreeExerciseItem[]) => setDbList(data))
      .catch((e) => console.warn('Failed to load exercises.json:', e));
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef1f5');

    const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.05, 50);
    // Framed slightly lower target so full body sits cleanly above the half-open sheet
    camera.position.set(0.55, 1.08, 2.75);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.72, 0);
    controls.update();
    controlsRef.current = controls;

    // Cancel camera glide if user grabs the canvas
    const onControlStart = () => {
      camGoalRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // Clean sculpture studio 3-point lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(2.5, 4.5, 3.0);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.72);
    fillLight.position.set(-3.0, 2.0, -2.0);
    scene.add(fillLight);

    const grid = new THREE.GridHelper(3.0, 14, 0xcbd5e1, 0xe2e8f0);
    scene.add(grid);

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);

    loader.load(
      '/models/suti_static.glb',
      (gltf) => {
        const root = gltf.scene;
        const collected: MeshEntry[] = [];

        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const mName = Array.isArray(mesh.material)
              ? mesh.material.map((m) => m.name).join(',')
              : mesh.material?.name || '';
            let category: MeshEntry['category'] = 'other';
            if (mName.includes('Skeleton')) category = 'skeleton';
            else if (mName.includes('Muscle')) category = 'muscle';

            if (category === 'muscle') {
              mesh.material = new THREE.MeshStandardMaterial({
                color: 0xb2b8c2,
                roughness: 0.46,
                metalness: 0.02,
              });
            } else if (category === 'skeleton') {
              mesh.material = new THREE.MeshStandardMaterial({
                color: 0xe6e4dd,
                roughness: 0.55,
              });
            }

            collected.push({ mesh, category, origMat: mesh.material });
          }
        });

        meshesRef.current = collected;
        scene.add(root);
        syncColors();
        setLoading(false);
      },
      (xhr) => {
        if (xhr.total > 0) setLoadPct(Math.round((xhr.loaded / xhr.total) * 100));
      },
      (err) => {
        console.error(err);
        setLoading(false);
      }
    );

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 7) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const visible = meshesRef.current.filter((m) => m.mesh.visible && m.category === 'muscle').map((m) => m.mesh);
      const hits = raycaster.intersectObjects(visible, false);
      if (hits.length === 0) return;

      const hit = hits[0].object as THREE.Mesh;
      const hitPt = hits[0].point;
      const muscleCn = getMuscleCn(hit.name);
      setTappedMuscle(muscleCn);

      const currentTool = toolRef.current;

      // Fig-4 style Callout Pin Mode
      if (currentTool === 'pin') {
        const note = activeNoteRef.current;
        const existingRole = note.userPainted[hit.name] || 'primary';
        setEditingPin({
          meshName: hit.name,
          pos: [Number(hitPt.x.toFixed(3)), Number(hitPt.y.toFixed(3)), Number(hitPt.z.toFixed(3))],
          title: muscleCn,
          cue: '',
          role: existingRole,
        });
        return;
      }

      if (currentTool !== 'orbit') {
        const note = activeNoteRef.current;
        let baseMap = { ...note.userPainted };
        if (Object.keys(baseMap).length === 0) {
          for (const entry of meshesRef.current) {
            if (entry.category !== 'muscle') continue;
            if (matchPrefix(entry.mesh.name, note.standardPrimary)) baseMap[entry.mesh.name] = 'primary';
            else if (matchPrefix(entry.mesh.name, note.standardStretch)) baseMap[entry.mesh.name] = 'stretch';
            else if (matchPrefix(entry.mesh.name, note.standardComp)) baseMap[entry.mesh.name] = 'comp';
          }
        }

        if (currentTool === 'erase') {
          delete baseMap[hit.name];
        } else {
          baseMap[hit.name] = currentTool;
        }

        const updatedNotes = (prev: AnatomyNote[]) => {
          const next = prev.map((n) => (n.id === note.id ? { ...n, userPainted: baseMap, updatedAt: '刚刚' } : n));
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        };
        setNotes(updatedNotes);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    const projVec = new THREE.Vector3();
    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);

      // Smooth iOS camera glide when preset view is clicked
      if (camGoalRef.current) {
        camera.position.lerp(camGoalRef.current.pos, 0.14);
        controls.target.lerp(camGoalRef.current.target, 0.14);
        if (
          camera.position.distanceTo(camGoalRef.current.pos) < 0.01 &&
          controls.target.distanceTo(camGoalRef.current.target) < 0.01
        ) {
          camGoalRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Project 3D callout pins to 2D screen space at 60fps
      if (showPinsRef.current) {
        const w = container.clientWidth;
        const h = container.clientHeight;
        const pins = activeNoteRef.current.pins || [];

        for (const pin of pins) {
          const grp = pinGroupRefs.current[pin.id];
          if (!grp) continue;
          projVec.set(pin.pos[0], pin.pos[1], pin.pos[2]).project(camera);

          if (projVec.z > 1 || projVec.z < -1) {
            grp.style.opacity = '0';
            grp.style.pointerEvents = 'none';
            continue;
          }

          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h;

          // Hide if behind top bar or outside screen
          if (sy < 54 || sy > h - 60 || sx < 8 || sx > w - 8) {
            grp.style.opacity = '0';
            grp.style.pointerEvents = 'none';
            continue;
          }

          grp.style.opacity = '1';
          grp.style.pointerEvents = 'auto';
          grp.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;

          // Auto-align leader line left or right depending on screen side (like Fig-4)
          const goRight = sx >= w * 0.48;
          const path = pinLineRefs.current[pin.id];
          const card = pinCardRefs.current[pin.id];
          if (path && card) {
            if (goRight) {
              path.setAttribute('d', 'M 0 0 L 14 -12 L 28 -12');
              card.style.left = '28px';
              card.style.right = 'auto';
              card.style.transform = 'translateY(-50%)';
            } else {
              path.setAttribute('d', 'M 0 0 L -14 -12 L -28 -12');
              card.style.left = 'auto';
              card.style.right = '28px';
              card.style.transform = 'translateY(-50%)';
            }
          }
        }
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      controls.removeEventListener('start', onControlStart);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    syncColors();
  }, [activeNoteId, notes]);

  useEffect(() => {
    for (const entry of meshesRef.current) {
      if (entry.category === 'muscle') entry.mesh.visible = showMuscles;
    }
  }, [showMuscles]);

  const setCameraPreset = (preset: 'front' | 'back' | 'full') => {
    if (preset === 'front') {
      camGoalRef.current = { pos: new THREE.Vector3(0.0, 1.02, 2.55), target: new THREE.Vector3(0, 0.78, 0) };
    } else if (preset === 'back') {
      camGoalRef.current = { pos: new THREE.Vector3(0.0, 1.02, -2.55), target: new THREE.Vector3(0, 0.78, 0) };
    } else {
      camGoalRef.current = { pos: new THREE.Vector3(0.6, 1.08, 2.8), target: new THREE.Vector3(0, 0.72, 0) };
    }
  };

  // Bottom Sheet iOS Real-Time Drag Handlers
  const onSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const currentH = dragHeightPx ?? getDetentPx(sheet);
    dragMetaRef.current = {
      active: true,
      startY: e.clientY,
      startH: currentH,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
      moved: false,
    };
  };

  const onSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = dragMetaRef.current;
    if (!m.active) return;
    const dy = e.clientY - m.startY;
    if (Math.abs(dy) > 4) m.moved = true;

    const now = performance.now();
    const dt = Math.max(now - m.lastT, 1);
    m.vy = (e.clientY - m.lastY) / dt; // px/ms (+ means dragging down)
    m.lastY = e.clientY;
    m.lastT = now;

    const minH = getDetentPx('collapsed');
    const maxH = getDetentPx('expanded');
    let nextH = m.startH - dy;
    // Rubber-band resistance past bounds
    if (nextH < minH) nextH = minH - (minH - nextH) * 0.25;
    if (nextH > maxH) nextH = maxH + (nextH - maxH) * 0.22;
    setDragHeightPx(nextH);
  };

  const onSheetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = dragMetaRef.current;
    if (!m.active) return;
    m.active = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!m.moved) {
      setDragHeightPx(null);
      setSheet((s) => (s === 'collapsed' ? 'half' : s === 'half' ? 'expanded' : 'collapsed'));
      return;
    }

    const currentH = dragHeightPx ?? m.startH;
    const cH = getDetentPx('collapsed');
    const hH = getDetentPx('half');
    const eH = getDetentPx('expanded');

    // Velocity-aware snap (iOS UISheet behavior)
    let nextState: SheetState = sheet;
    if (m.vy > 0.45) {
      // Fast swipe down
      nextState = currentH > hH ? 'half' : 'collapsed';
    } else if (m.vy < -0.45) {
      // Fast swipe up
      nextState = currentH < hH ? 'half' : 'expanded';
    } else {
      // Nearest detent
      const dists: [SheetState, number][] = [
        ['collapsed', Math.abs(currentH - cH)],
        ['half', Math.abs(currentH - hH)],
        ['expanded', Math.abs(currentH - eH)],
      ];
      dists.sort((a, b) => a[1] - b[1]);
      nextState = dists[0][0];
    }

    setDragHeightPx(null);
    setSheet(nextState);
  };

  const handleClearPaint = () => {
    updateActiveNote({ userPainted: {}, standardPrimary: [], standardStretch: [], standardComp: [] });
    notify('已清空当前动作标色');
  };

  const handleSavePin = () => {
    if (!editingPin || !editingPin.title.trim()) return;
    const currentPins = activeNote.pins || [];
    let nextPins: PinTag[];
    if (editingPin.id) {
      nextPins = currentPins.map((p) =>
        p.id === editingPin.id
          ? { ...p, title: editingPin.title.trim(), cue: editingPin.cue.trim(), role: editingPin.role }
          : p
      );
      notify('已更新 3D 标签');
    } else {
      const newPin: PinTag = {
        id: `pin_${Date.now()}`,
        meshName: editingPin.meshName,
        pos: editingPin.pos,
        title: editingPin.title.trim(),
        cue: editingPin.cue.trim(),
        role: editingPin.role,
      };
      nextPins = [...currentPins, newPin];
      notify('已贴上 3D 解剖标签');
    }
    updateActiveNote({ pins: nextPins });
    setEditingPin(null);
  };

  const handleDeletePin = (pinId: string) => {
    const nextPins = (activeNote.pins || []).filter((p) => p.id !== pinId);
    updateActiveNote({ pins: nextPins });
    setEditingPin(null);
    notify('已移除标签');
  };

  const handleAddCustomNote = (titleText: string) => {
    const clean = titleText.trim();
    if (!clean) return;
    const newNote: AnatomyNote = {
      id: `custom_${Date.now()}`,
      title: clean,
      enTitle: clean,
      category: '自定义动作笔记',
      equipment: '自由配置',
      has3DClip: false,
      standardPrimary: [],
      standardStretch: [],
      standardComp: [],
      userPainted: {},
      pins: [],
      cues: [],
      hacks: [],
      userNote: '',
      updatedAt: '刚刚',
    };
    persistNotes([newNote, ...notes]);
    setActiveNoteId(newNote.id);
    setShowSwitcher(false);
    setDbQuery('');
    setSheet('half');
    notify(`已新建「${clean}」，点选 3D 肌肉即可标注`);
  };

  const handleImportDbExercise = (ex: FreeExerciseItem) => {
    const primaryPrefixes = ex.primaryMuscles.flatMap((m) => DB_MUSCLE_TO_MESHES[m] || []);
    const secondaryPrefixes = ex.secondaryMuscles.flatMap((m) => DB_MUSCLE_TO_MESHES[m] || []);
    const primaryCn = ex.primaryMuscles.map((m) => MUSCLE_GROUP_CN[m] || m).join('、') || '综合肌群';
    const eqCn = ex.equipment ? EQUIPMENT_CN[ex.equipment] || ex.equipment : '徒手';
    const catCn = ex.category ? CATEGORY_CN[ex.category] || '力量训练' : '力量训练';
    const titleZh = ex.nameZh || ex.name;
    const cuesZh = ex.instructionsZh && ex.instructionsZh.length > 0 ? ex.instructionsZh : ex.instructions || [];

    const newNote: AnatomyNote = {
      id: `db_${Date.now()}`,
      title: titleZh,
      enTitle: ex.name,
      category: `${catCn} · 主练 ${primaryCn}`,
      equipment: eqCn,
      has3DClip: false,
      standardPrimary: primaryPrefixes,
      standardStretch: [],
      standardComp: secondaryPrefixes,
      userPainted: {},
      pins: [],
      cues: cuesZh,
      hacks: [],
      userNote: '',
      updatedAt: '刚刚',
    };
    persistNotes([newNote, ...notes]);
    setActiveNoteId(newNote.id);
    setShowSwitcher(false);
    setSheet('half');
    notify(`已导入「${titleZh}」并预标目标肌群`);
  };

  const handleAddHack = () => {
    if (!newHackInput.trim()) return;
    updateActiveNote({ hacks: [...activeNote.hacks, newHackInput.trim()] });
    setNewHackInput('');
  };

  const handleRemoveHack = (idx: number) => {
    updateActiveNote({ hacks: activeNote.hacks.filter((_, i) => i !== idx) });
  };

  const handleRemovePaintedMesh = (meshName: string) => {
    const next = { ...activeNote.userPainted };
    delete next[meshName];
    updateActiveNote({ userPainted: next });
  };

  const paintedEntries = Object.entries(activeNote.userPainted) as [string, BrushColor][];
  const computedSheetHeight = dragHeightPx !== null ? `${dragHeightPx}px` : `${getDetentPx(sheet)}px`;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#eef1f5' }}>
      {/* Fullscreen 3D Static Gray-Clay Canvas */}
      <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />

      {/* Fig-4 Style 3D Anatomical Callout Pins Overlay */}
      {showPins && activePins.length > 0 && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 12 }}>
          {activePins.map((pin) => {
            const cfg = BRUSH_STYLE[pin.role];
            return (
              <div
                key={pin.id}
                ref={(el) => {
                  pinGroupRefs.current[pin.id] = el;
                }}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  opacity: 0,
                  transition: 'opacity 0.15s ease',
                  willChange: 'transform',
                }}
              >
                {/* Glowing Anchor Dot on Muscle */}
                <div
                  style={{
                    position: 'absolute',
                    left: -5,
                    top: -5,
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    background: cfg.dot,
                    border: '2px solid #fff',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.28)',
                  }}
                />
                {/* SVG Elbowed Leader Line */}
                <svg
                  width="80"
                  height="40"
                  viewBox="-40 -20 80 40"
                  style={{ position: 'absolute', left: -40, top: -20, overflow: 'visible', pointerEvents: 'none' }}
                >
                  <path
                    ref={(el) => {
                      pinLineRefs.current[pin.id] = el;
                    }}
                    d="M 0 0 L 14 -12 L 28 -12"
                    fill="none"
                    stroke="rgba(17,24,39,0.55)"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
                {/* Frosted Callout Label Card */}
                <button
                  ref={(el) => {
                    pinCardRefs.current[pin.id] = el;
                  }}
                  onClick={() => setEditingPin(pin)}
                  className="ios-btn"
                  style={{
                    position: 'absolute',
                    top: -12,
                    left: 28,
                    transform: 'translateY(-50%)',
                    background: 'rgba(255,255,255,0.94)',
                    backdropFilter: 'blur(16px)',
                    WebkitBackdropFilter: 'blur(16px)',
                    border: `1px solid rgba(17,24,39,0.08)`,
                    borderLeft: `3px solid ${cfg.dot}`,
                    borderRadius: 10,
                    padding: '5px 9px',
                    boxShadow: '0 4px 14px rgba(15,23,42,0.12)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    pointerEvents: 'auto',
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#111827', lineHeight: 1.25 }}>{pin.title}</div>
                  {pin.cue && (
                    <div style={{ fontSize: 10, color: '#4b5563', marginTop: 1, lineHeight: 1.2 }}>{pin.cue}</div>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Top Safe-Area Floating Header */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingTop: 'max(12px, env(safe-area-inset-top))',
          paddingLeft: 12,
          paddingRight: 12,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          zIndex: 25,
          pointerEvents: 'none',
        }}
      >
        <button
          onClick={() => setShowSwitcher((v) => !v)}
          className="ios-btn"
          style={{
            pointerEvents: 'auto',
            background: 'rgba(255,255,255,0.9)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid rgba(17,24,39,0.08)',
            borderRadius: 20,
            padding: '7px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            boxShadow: '0 4px 16px rgba(15,23,42,0.07)',
            cursor: 'pointer',
            maxWidth: '54%',
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: '#111827',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {activeNote.title}
          </span>
          <span style={{ fontSize: 11, color: '#6b7280', whiteSpace: 'nowrap', flexShrink: 0 }}>▾ 动作库</span>
        </button>

        <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto', flexShrink: 0 }}>
          <button
            onClick={() => setShowPins((v) => !v)}
            className="ios-btn"
            style={{
              background: showPins ? '#111827' : 'rgba(255,255,255,0.9)',
              color: showPins ? '#fff' : '#111827',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid rgba(17,24,39,0.08)',
              borderRadius: 16,
              padding: '7px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            标签
          </button>
          <button
            onClick={handleClearPaint}
            className="ios-btn"
            style={{
              background: 'rgba(255,255,255,0.9)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid rgba(17,24,39,0.08)',
              borderRadius: 16,
              padding: '7px 10px',
              fontSize: 12,
              fontWeight: 600,
              color: '#ef4444',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            清空
          </button>
          <button
            onClick={() => setCameraPreset('full')}
            className="ios-btn"
            style={{
              background: 'rgba(255,255,255,0.9)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid rgba(17,24,39,0.08)',
              borderRadius: 16,
              padding: '7px 10px',
              fontSize: 12,
              fontWeight: 600,
              color: '#111827',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            复位
          </button>
        </div>
      </div>

      {/* Tapped Muscle Name Pill */}
      {tappedMuscle && (
        <div
          key={tappedMuscle}
          className="ios-pop"
          style={{
            position: 'absolute',
            top: 'calc(max(12px, env(safe-area-inset-top)) + 44px)',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(17,24,39,0.86)',
            backdropFilter: 'blur(12px)',
            color: '#fff',
            padding: '5px 14px',
            borderRadius: 20,
            fontSize: 12,
            fontWeight: 600,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            zIndex: 24,
          }}
        >
          {tappedMuscle}
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className="ios-pop"
          style={{
            position: 'absolute',
            top: 'calc(max(12px, env(safe-area-inset-top)) + 78px)',
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#111827',
            color: '#fff',
            padding: '7px 15px',
            borderRadius: 20,
            fontSize: 12,
            fontWeight: 600,
            zIndex: 50,
            whiteSpace: 'nowrap',
            boxShadow: '0 8px 20px rgba(0,0,0,0.18)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Quick Camera View Pill (Bottom-Left above sheet) */}
      {sheet !== 'expanded' && (
        <div
          style={{
            position: 'absolute',
            left: 12,
            bottom: `calc(${computedSheetHeight} + 12px)`,
            transition: dragHeightPx !== null ? 'none' : 'bottom 0.34s cubic-bezier(0.32, 0.72, 0, 1)',
            display: 'flex',
            gap: 4,
            background: 'rgba(255,255,255,0.88)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            border: '1px solid rgba(17,24,39,0.08)',
            borderRadius: 18,
            padding: 4,
            boxShadow: '0 4px 14px rgba(15,23,42,0.07)',
            zIndex: 18,
          }}
        >
          {[
            { id: 'front', label: '正面' },
            { id: 'back', label: '背面' },
            { id: 'full', label: '全身' },
          ].map((v) => (
            <button
              key={v.id}
              onClick={() => setCameraPreset(v.id as 'front' | 'back' | 'full')}
              className="ios-btn"
              style={{
                border: 'none',
                background: 'transparent',
                borderRadius: 14,
                padding: '5px 9px',
                fontSize: 11,
                fontWeight: 600,
                color: '#374151',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {/* Right Floating Brush + Pin Capsule */}
      <div
        style={{
          position: 'absolute',
          right: 12,
          top: '16%',
          background: 'rgba(255,255,255,0.92)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          border: '1px solid rgba(17,24,39,0.08)',
          borderRadius: 24,
          padding: '7px 5px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          boxShadow: '0 8px 24px rgba(15,23,42,0.08)',
          zIndex: 18,
        }}
      >
        {[
          { id: 'orbit', icon: '🖐', tip: '浏览' },
          { id: 'pin', icon: '📌', tip: '贴标签' },
          { id: 'primary', icon: '🔴', tip: '主发力' },
          { id: 'stretch', icon: '🔵', tip: '牵拉' },
          { id: 'comp', icon: '🟡', tip: '代偿' },
          { id: 'erase', icon: '🧹', tip: '擦除' },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => {
              setTool(item.id as ToolMode);
              if (item.id === 'pin') notify('点击 3D 肌肉即可贴上解剖标签');
            }}
            className="ios-btn"
            title={item.tip}
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              border: tool === item.id ? '2px solid #111827' : '1px solid transparent',
              background: tool === item.id ? '#eef1f5' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 16,
              cursor: 'pointer',
            }}
          >
            {item.icon}
          </button>
        ))}
        <div style={{ height: 1, background: '#e5e7eb', margin: '1px 6px' }} />
        <button
          onClick={() => setShowMuscles((v) => !v)}
          className="ios-btn"
          title="显示/隐藏肌肉透视骨骼"
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            border: 'none',
            background: showMuscles ? 'transparent' : '#111827',
            color: showMuscles ? '#111827' : '#fff',
            fontSize: 16,
            cursor: 'pointer',
          }}
        >
          🦴
        </button>
      </div>

      {/* Loading Overlay */}
      {loading && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(238,241,245,0.95)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 45,
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>正在加载 3D 灰模素体...</div>
          <div style={{ fontSize: 13, color: '#6b7280', marginTop: 6 }}>{loadPct}%</div>
        </div>
      )}

      {/* Fig-4 Callout Pin Editor Modal */}
      {editingPin && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(15,23,42,0.28)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 55,
          }}
          onClick={() => setEditingPin(null)}
        >
          <div
            className="ios-modal"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 360,
              background: 'rgba(255,255,255,0.98)',
              borderRadius: 20,
              padding: 16,
              boxShadow: '0 24px 48px rgba(15,23,42,0.22)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>{editingPin.id ? '编辑 3D 标签' : '贴上 3D 解剖标签'}</span>
              <span style={{ fontSize: 11, color: '#6b7280' }}>{getMuscleCn(editingPin.meshName)}</span>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              {(['primary', 'stretch', 'comp'] as BrushColor[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setEditingPin({ ...editingPin, role: r })}
                  className="ios-btn"
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 10,
                    border: editingPin.role === r ? `1.5px solid ${BRUSH_STYLE[r].dot}` : '1px solid #e5e7eb',
                    background: editingPin.role === r ? BRUSH_STYLE[r].bgSoft : '#f9fafb',
                    fontSize: 12,
                    fontWeight: 600,
                    color: '#111827',
                    cursor: 'pointer',
                  }}
                >
                  {BRUSH_STYLE[r].label}
                </button>
              ))}
            </div>

            <input
              value={editingPin.title}
              onChange={(e) => setEditingPin({ ...editingPin, title: e.target.value })}
              placeholder="标签标题（如：斜方肌上束）"
              style={{
                background: '#f3f4f6',
                border: '1px solid #e5e7eb',
                borderRadius: 10,
                padding: '9px 11px',
                fontSize: 13,
                fontWeight: 600,
              }}
            />

            <input
              value={editingPin.cue}
              onChange={(e) => setEditingPin({ ...editingPin, cue: e.target.value })}
              placeholder="发力提示 / 对应动作（如：沉肩下压 · 弹力带面拉）"
              style={{
                background: '#f3f4f6',
                border: '1px solid #e5e7eb',
                borderRadius: 10,
                padding: '9px 11px',
                fontSize: 12,
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
              {editingPin.id ? (
                <button
                  onClick={() => handleDeletePin(editingPin.id!)}
                  className="ios-btn"
                  style={{
                    border: 'none',
                    background: '#fee2e2',
                    color: '#dc2626',
                    borderRadius: 10,
                    padding: '8px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  删除标签
                </button>
              ) : (
                <div />
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={() => setEditingPin(null)}
                  className="ios-btn"
                  style={{
                    border: 'none',
                    background: '#f3f4f6',
                    color: '#374151',
                    borderRadius: 10,
                    padding: '8px 14px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  取消
                </button>
                <button
                  onClick={handleSavePin}
                  className="ios-btn"
                  style={{
                    border: 'none',
                    background: '#111827',
                    color: '#fff',
                    borderRadius: 10,
                    padding: '8px 16px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  保存标签
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notebook + 876 Exercise Library Switcher Modal */}
      {showSwitcher && (
        <div
          className="ios-modal"
          style={{
            position: 'absolute',
            top: 'calc(max(12px, env(safe-area-inset-top)) + 48px)',
            left: 12,
            right: 12,
            bottom: 24,
            background: 'rgba(255,255,255,0.97)',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            border: '1px solid rgba(17,24,39,0.08)',
            borderRadius: 22,
            padding: 14,
            zIndex: 35,
            boxShadow: '0 24px 48px rgba(15,23,42,0.18)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            overflowY: 'auto',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>我的动作笔记 & 876 动作模板库</span>
            <button
              onClick={() => setShowSwitcher(false)}
              className="ios-btn"
              style={{ border: 'none', background: '#f3f4f6', borderRadius: 10, padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              关闭
            </button>
          </div>

          {/* Search or Create New */}
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={dbQuery}
              onChange={(e) => setDbQuery(e.target.value)}
              placeholder="搜中文/英文动作，或输入动作名新建..."
              style={{
                flex: 1,
                background: '#f3f4f6',
                border: '1px solid #e5e7eb',
                borderRadius: 12,
                padding: '9px 12px',
                fontSize: 13,
              }}
            />
            {dbQuery.trim() && (
              <button
                onClick={() => handleAddCustomNote(dbQuery)}
                className="ios-btn"
                style={{
                  background: '#111827',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 12,
                  padding: '0 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                + 新建「{dbQuery.trim().slice(0, 6)}」
              </button>
            )}
          </div>

          {/* My Saved Notes */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#6b7280', marginBottom: 6 }}>我的动作笔记本 ({notes.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {notes.map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    setActiveNoteId(n.id);
                    setShowSwitcher(false);
                  }}
                  className="ios-btn"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 14,
                    background: n.id === activeNote.id ? '#f3f4f6' : '#fff',
                    border: n.id === activeNote.id ? '1.5px solid #111827' : '1px solid #e5e7eb',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{n.title}</span>
                    <span style={{ fontSize: 11, color: '#6b7280' }}>{n.updatedAt}</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
                    {n.category} · 标签 {(n.pins || []).length} 个 · 技巧 {n.hacks.length} 条
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 876 Chinese Localized Exercise Templates */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#6b7280', marginBottom: 6 }}>
              从 876 中文动作库一键导入（自动预标目标肌群）
            </div>
            <div className="no-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 8 }}>
              <button
                onClick={() => setDbMuscleFilter('all')}
                className="ios-btn"
                style={{
                  whiteSpace: 'nowrap',
                  padding: '5px 12px',
                  borderRadius: 16,
                  border: '1px solid #e5e7eb',
                  background: dbMuscleFilter === 'all' ? '#111827' : '#f3f4f6',
                  color: dbMuscleFilter === 'all' ? '#fff' : '#374151',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                全部
              </button>
              {Object.entries(MUSCLE_GROUP_CN).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setDbMuscleFilter(k)}
                  className="ios-btn"
                  style={{
                    whiteSpace: 'nowrap',
                    padding: '5px 12px',
                    borderRadius: 16,
                    border: '1px solid #e5e7eb',
                    background: dbMuscleFilter === k ? '#111827' : '#f3f4f6',
                    color: dbMuscleFilter === k ? '#fff' : '#374151',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {dbList
                .filter((ex) => {
                  if (dbMuscleFilter !== 'all' && !ex.primaryMuscles.includes(dbMuscleFilter)) return false;
                  if (dbQuery.trim()) {
                    const q = dbQuery.trim().toLowerCase();
                    const zh = (ex.nameZh || '').toLowerCase();
                    return zh.includes(q) || ex.name.toLowerCase().includes(q);
                  }
                  return true;
                })
                .slice(0, 50)
                .map((ex, i) => (
                  <div
                    key={`${ex.name}_${i}`}
                    onClick={() => handleImportDbExercise(ex)}
                    className="ios-btn"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>{ex.nameZh || ex.name}</div>
                      <div style={{ fontSize: 11, color: '#ef4444', marginTop: 2 }}>
                        主练：{ex.primaryMuscles.map((m) => MUSCLE_GROUP_CN[m] || m).join('、')}
                        {ex.equipment ? ` · ${EQUIPMENT_CN[ex.equipment] || ex.equipment}` : ''}
                      </div>
                    </div>
                    <span style={{ fontSize: 12, color: '#2563eb', fontWeight: 600, whiteSpace: 'nowrap' }}>+ 导入</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* iOS Spring Draggable 3-Tier Bottom Sheet */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: computedSheetHeight,
          background: 'rgba(255,255,255,0.95)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          boxShadow: '0 -10px 32px rgba(15,23,42,0.1)',
          transition: dragHeightPx !== null ? 'none' : 'height 0.34s cubic-bezier(0.32, 0.72, 0, 1)',
          display: 'flex',
          flexDirection: 'column',
          zIndex: 20,
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {/* Real-time Draggable Handle Header (touch-action: none fixes mobile pull-down!) */}
        <div
          onPointerDown={onSheetPointerDown}
          onPointerMove={onSheetPointerMove}
          onPointerUp={onSheetPointerUp}
          onPointerCancel={onSheetPointerUp}
          style={{
            padding: '10px 16px 10px',
            cursor: 'grab',
            flexShrink: 0,
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          <div style={{ width: 40, height: 4.5, borderRadius: 3, background: '#cbd5e1', margin: '0 auto 10px' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 700,
                  color: '#111827',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {activeNote.title}
              </div>
              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 1 }}>{activeNote.category}</div>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: '#4b5563',
                background: '#f3f4f6',
                padding: '4px 9px',
                borderRadius: 12,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {sheet === 'collapsed' ? '上拉展开 ▴' : sheet === 'half' ? '上下拖动 ⇅' : '下拉收起 ▾'}
            </span>
          </div>
        </div>

        {/* Scrollable Note Content */}
        {sheet !== 'collapsed' && (
          <div style={{ flex: 1, overflowY: 'auto', padding: '2px 16px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* 3D Anatomical Callout Pins Section (Fig-4 Style) */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 16, padding: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>📌 3D 肌肉标签 ({activePins.length})</span>
                <button
                  onClick={() => {
                    setTool('pin');
                    setSheet('collapsed');
                    notify('点击 3D 素体肌肉即可贴上标签');
                  }}
                  className="ios-btn"
                  style={{
                    border: 'none',
                    background: '#111827',
                    color: '#fff',
                    borderRadius: 10,
                    padding: '4px 9px',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  + 在模型贴标签
                </button>
              </div>
              {activePins.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activePins.map((pin) => (
                    <div
                      key={pin.id}
                      onClick={() => setEditingPin(pin)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: '#fff',
                        border: '1px solid #e5e7eb',
                        borderLeft: `3px solid ${BRUSH_STYLE[pin.role].dot}`,
                        borderRadius: 10,
                        padding: '7px 10px',
                        cursor: 'pointer',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#111827' }}>{pin.title}</div>
                        {pin.cue && <div style={{ fontSize: 11, color: '#6b7280', marginTop: 1 }}>{pin.cue}</div>}
                      </div>
                      <span style={{ fontSize: 11, color: '#6b7280' }}>编辑</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 11, color: '#64748b' }}>
                  右侧选择 📌 后点击 3D 肌肉，可像图谱一样拉出指引线标签。
                </div>
              )}
            </div>

            {/* Annotated Muscle Chips */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 16, padding: 11 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                🎯 已标注目标肌群（右侧选 🔴/🔵/🟡 点选模型增减）
              </div>
              {paintedEntries.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {paintedEntries.map(([meshName, role]) => (
                    <span
                      key={meshName}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        background: '#fff',
                        border: `1px solid ${BRUSH_STYLE[role].dot}`,
                        borderRadius: 14,
                        padding: '4px 9px',
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      <span style={{ width: 7, height: 7, borderRadius: 4, background: BRUSH_STYLE[role].dot }} />
                      {getMuscleCn(meshName)}
                      <button
                        onClick={() => handleRemovePaintedMesh(meshName)}
                        style={{ border: 'none', background: 'none', color: '#9ca3af', cursor: 'pointer', padding: 0, fontSize: 12 }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 11, color: '#64748b' }}>
                  当前展示预设参考色；在右侧选 🔴/🔵/🟡 点选 3D 模型即可保存为你自己的肌群标注。
                </div>
              )}
            </div>

            {/* Editable Technique & Hacks List */}
            <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 16, padding: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#9a3412', marginBottom: 8 }}>
                ⚡ 动作技巧与募集感“邪修”心得
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                {activeNote.hacks.map((h, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 8,
                      fontSize: 12,
                      color: '#431407',
                      lineHeight: 1.5,
                    }}
                  >
                    <span>• {h}</span>
                    <button
                      onClick={() => handleRemoveHack(i)}
                      style={{ border: 'none', background: 'none', color: '#c2410c', cursor: 'pointer', fontSize: 12 }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  value={newHackInput}
                  onChange={(e) => setNewHackInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddHack()}
                  placeholder="添加一条新技巧或找感觉窍门..."
                  style={{
                    flex: 1,
                    background: '#fff',
                    border: '1px solid #fdba74',
                    borderRadius: 10,
                    padding: '7px 10px',
                    fontSize: 12,
                  }}
                />
                <button
                  onClick={handleAddHack}
                  className="ios-btn"
                  style={{
                    background: '#ea580c',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 10,
                    padding: '7px 12px',
                    fontSize: 11,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                >
                  + 添加
                </button>
              </div>
            </div>

            {/* Freeform Personal Notes */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>📝 个人训练笔记</div>
              <textarea
                rows={3}
                value={activeNote.userNote}
                onChange={(e) => updateActiveNote({ userNote: e.target.value })}
                placeholder="写下动作细节、呼吸节奏、代偿提醒..."
                style={{
                  width: '100%',
                  background: '#f3f4f6',
                  border: '1px solid #e5e7eb',
                  borderRadius: 12,
                  padding: 10,
                  fontSize: 13,
                  color: '#111827',
                  resize: 'none',
                }}
              />
            </div>

            {activeNote.cues.length > 0 && (
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 16, padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>📐 标准动作步骤参考</div>
                {activeNote.cues.map((c, i) => (
                  <div key={i} style={{ fontSize: 12, color: '#475569', lineHeight: 1.55, marginBottom: 4 }}>
                    {i + 1}. {c}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
