import { Tikz3DScene, TikzSceneState } from '../types/tikz';
import { inferFacesFrom3D, project3DSceneTo2DState } from './geometry3d';

export interface ScenePreset {
  id: string;
  name: string;
  description: string;
  state: TikzSceneState;
}

export const DEFAULT_3D_BASIS = {
  scale: 1,
  baseVx: { x: 1, y: 0 },
  baseVy: { x: -0.5, y: -0.35 },
  baseVz: { x: 0, y: 1 },
};

export function createEmpty3DScene(): Tikz3DScene {
  return {
    points: [],
    edges: [],
    faces: [],
    yawDeg: 0,
    pitchDeg: 0,
    ...DEFAULT_3D_BASIS,
  };
}

export function createPyramid3DState(): TikzSceneState {
  const points = [
    { id: 'p3_A', name: 'A', x: 0, y: 0, z: 0, labelPos: 'left' as const, color: '#0f172a' },
    { id: 'p3_B', name: 'B', x: 0, y: 3, z: 0, labelPos: 'below left' as const, color: '#0f172a' },
    { id: 'p3_C', name: 'C', x: 4, y: 3, z: 0, labelPos: 'below right' as const, color: '#0f172a' },
    { id: 'p3_D', name: 'D', x: 4, y: 0, z: 0, labelPos: 'right' as const, color: '#0f172a' },
    { id: 'p3_S', name: 'S', x: 0, y: 0, z: 3.5, labelPos: 'above' as const, color: '#0f172a' },
  ];
  const edges = [
    { id: 'e3_1', from: 'p3_A', to: 'p3_B', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_2', from: 'p3_B', to: 'p3_C', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_3', from: 'p3_C', to: 'p3_D', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_4', from: 'p3_D', to: 'p3_A', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_5', from: 'p3_S', to: 'p3_A', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_6', from: 'p3_S', to: 'p3_B', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_7', from: 'p3_S', to: 'p3_C', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_8', from: 'p3_S', to: 'p3_D', visibilityMode: 'auto' as const, color: '#0f172a' },
  ];
  const scene3D: Tikz3DScene = {
    points,
    edges,
    faces: inferFacesFrom3D(points, edges),
    yawDeg: 0,
    pitchDeg: 0,
    ...DEFAULT_3D_BASIS,
  };
  return project3DSceneTo2DState(scene3D);
}

export function createTetrahedron3DState(): TikzSceneState {
  const points = [
    { id: 'p3_A', name: 'A', x: 0, y: 0, z: 0, labelPos: 'left' as const, color: '#0f172a' },
    { id: 'p3_B', name: 'B', x: 1.4, y: 3, z: 0, labelPos: 'below' as const, color: '#0f172a' },
    { id: 'p3_C', name: 'C', x: 4, y: 0.4, z: 0, labelPos: 'right' as const, color: '#0f172a' },
    { id: 'p3_S', name: 'S', x: 1.5, y: 1, z: 3.4, labelPos: 'above' as const, color: '#0f172a' },
  ];
  const edges = [
    { id: 'e3_1', from: 'p3_A', to: 'p3_B', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_2', from: 'p3_B', to: 'p3_C', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_3', from: 'p3_C', to: 'p3_A', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_4', from: 'p3_S', to: 'p3_A', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_5', from: 'p3_S', to: 'p3_B', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_6', from: 'p3_S', to: 'p3_C', visibilityMode: 'auto' as const, color: '#0f172a' },
  ];
  const scene3D: Tikz3DScene = {
    points,
    edges,
    faces: inferFacesFrom3D(points, edges),
    yawDeg: 0,
    pitchDeg: 0,
    ...DEFAULT_3D_BASIS,
  };
  return project3DSceneTo2DState(scene3D);
}

export function createBox3DState(): TikzSceneState {
  const points = [
    { id: 'p3_A', name: 'A', x: 0, y: 0, z: 0, labelPos: 'left' as const, color: '#0f172a' },
    { id: 'p3_B', name: 'B', x: 0, y: 2.6, z: 0, labelPos: 'below left' as const, color: '#0f172a' },
    { id: 'p3_C', name: 'C', x: 3.6, y: 2.6, z: 0, labelPos: 'below right' as const, color: '#0f172a' },
    { id: 'p3_D', name: 'D', x: 3.6, y: 0, z: 0, labelPos: 'right' as const, color: '#0f172a' },
    { id: 'p3_Ap', name: "A'", x: 0, y: 0, z: 2.6, labelPos: 'above left' as const, color: '#0f172a' },
    { id: 'p3_Bp', name: "B'", x: 0, y: 2.6, z: 2.6, labelPos: 'left' as const, color: '#0f172a' },
    { id: 'p3_Cp', name: "C'", x: 3.6, y: 2.6, z: 2.6, labelPos: 'above right' as const, color: '#0f172a' },
    { id: 'p3_Dp', name: "D'", x: 3.6, y: 0, z: 2.6, labelPos: 'above right' as const, color: '#0f172a' },
  ];
  const edges = [
    { id: 'e3_1', from: 'p3_A', to: 'p3_B', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_2', from: 'p3_B', to: 'p3_C', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_3', from: 'p3_C', to: 'p3_D', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_4', from: 'p3_D', to: 'p3_A', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_5', from: 'p3_Ap', to: 'p3_Bp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_6', from: 'p3_Bp', to: 'p3_Cp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_7', from: 'p3_Cp', to: 'p3_Dp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_8', from: 'p3_Dp', to: 'p3_Ap', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_9', from: 'p3_A', to: 'p3_Ap', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_10', from: 'p3_B', to: 'p3_Bp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_11', from: 'p3_C', to: 'p3_Cp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_12', from: 'p3_D', to: 'p3_Dp', visibilityMode: 'auto' as const, color: '#0f172a' },
  ];
  const scene3D: Tikz3DScene = {
    points,
    edges,
    faces: inferFacesFrom3D(points, edges),
    yawDeg: 0,
    pitchDeg: 0,
    ...DEFAULT_3D_BASIS,
  };
  return project3DSceneTo2DState(scene3D);
}

export function createPrism3DState(): TikzSceneState {
  const points = [
    { id: 'p3_A', name: 'A', x: 0, y: 0, z: 0, labelPos: 'left' as const, color: '#0f172a' },
    { id: 'p3_B', name: 'B', x: 1.4, y: 2.8, z: 0, labelPos: 'below' as const, color: '#0f172a' },
    { id: 'p3_C', name: 'C', x: 3.8, y: 0.4, z: 0, labelPos: 'right' as const, color: '#0f172a' },
    { id: 'p3_Ap', name: "A'", x: 0, y: 0, z: 3.0, labelPos: 'above left' as const, color: '#0f172a' },
    { id: 'p3_Bp', name: "B'", x: 1.4, y: 2.8, z: 3.0, labelPos: 'above' as const, color: '#0f172a' },
    { id: 'p3_Cp', name: "C'", x: 3.8, y: 0.4, z: 3.0, labelPos: 'above right' as const, color: '#0f172a' },
  ];
  const edges = [
    { id: 'e3_1', from: 'p3_A', to: 'p3_B', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_2', from: 'p3_B', to: 'p3_C', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_3', from: 'p3_C', to: 'p3_A', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_4', from: 'p3_Ap', to: 'p3_Bp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_5', from: 'p3_Bp', to: 'p3_Cp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_6', from: 'p3_Cp', to: 'p3_Ap', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_7', from: 'p3_A', to: 'p3_Ap', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_8', from: 'p3_B', to: 'p3_Bp', visibilityMode: 'auto' as const, color: '#0f172a' },
    { id: 'e3_9', from: 'p3_C', to: 'p3_Cp', visibilityMode: 'auto' as const, color: '#0f172a' },
  ];
  const scene3D: Tikz3DScene = {
    points,
    edges,
    faces: inferFacesFrom3D(points, edges),
    yawDeg: 0,
    pitchDeg: 0,
    ...DEFAULT_3D_BASIS,
  };
  return project3DSceneTo2DState(scene3D);
}

export const SCENE_PRESETS: ScenePreset[] = [
  {
    id: 'empty',
    name: 'Bảng trắng',
    description: 'Bắt đầu vẽ mới',
    state: {
      points: [],
      segments: [],
      circles: [],
      polygons: [],
      labels: [],
      axes: [],
      plots: [],
      transform: {
        mode: 'bake',
        rotateDeg: 0,
        translateX: 0,
        translateY: 0,
        pivotX: 0,
        pivotY: 0,
      },
    },
  },
];
