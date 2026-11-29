import { SelectableTarget, SelectionTarget, TikzSceneState } from '../types/tikz';
import { project3DSceneTo2DState } from './geometry3d';

type NonNullSelection = Exclude<SelectionTarget, null>;

export function isSameTarget(a: SelectableTarget, b: SelectableTarget): boolean {
  return a.type === b.type && a.id === b.id;
}

export function hasTarget(
  list: SelectableTarget[],
  target: SelectableTarget
): boolean {
  return list.some((item) => isSameTarget(item, target));
}

export function toggleTargetInSelection(
  list: SelectableTarget[],
  target: SelectableTarget
): SelectableTarget[] {
  if (hasTarget(list, target)) {
    return list.filter((item) => !isSameTarget(item, target));
  }
  return [...list, target];
}

export function mergeTargetSelections(
  base: SelectableTarget[],
  extra: SelectableTarget[]
): SelectableTarget[] {
  const result = [...base];
  for (const t of extra) {
    if (!hasTarget(result, t)) {
      result.push(t);
    }
  }
  return result;
}

export function isTargetHidden(
  state: TikzSceneState,
  target: NonNullSelection
): boolean {
  if (target.type === 'point') {
    return Boolean(state.points.find((p) => p.id === target.id)?.hidden);
  }
  if (target.type === 'segment') {
    return Boolean(state.segments.find((s) => s.id === target.id)?.hidden);
  }
  if (target.type === 'circle') {
    return Boolean(state.circles.find((c) => c.id === target.id)?.hidden);
  }
  if (target.type === 'polygon') {
    return Boolean(state.polygons.find((p) => p.id === target.id)?.hidden);
  }
  if (target.type === 'label') {
    return Boolean(state.labels.find((l) => l.id === target.id)?.hidden);
  }
  if (target.type === 'edgeLabel') {
    return Boolean(state.edgeLabels?.find((l) => l.id === target.id)?.hidden);
  }
  if (target.type === 'axes') {
    return Boolean(state.axes?.find((a) => a.id === target.id)?.hidden);
  }
  if (target.type === 'plot') {
    return Boolean(state.plots?.find((p) => p.id === target.id)?.hidden);
  }
  if (target.type === 'inequality') {
    return Boolean(state.inequalities?.find((iq) => iq.id === target.id)?.hidden);
  }
  if (target.type === 'number_line') {
    return Boolean(state.numberLines?.find((nl) => nl.id === target.id)?.hidden);
  }
  return false;
}

export function setTargetHidden(
  state: TikzSceneState,
  target: NonNullSelection,
  hidden: boolean
): TikzSceneState {
  if (target.type === 'point') {
    if (state.scene3D) {
      const next3D = {
        ...state.scene3D,
        points: state.scene3D.points.map((p) =>
          p.id === target.id ? { ...p, hidden } : p
        ),
      };
      return project3DSceneTo2DState(next3D, state);
    }
    return {
      ...state,
      points: state.points.map((p) =>
        p.id === target.id ? { ...p, hidden } : p
      ),
    };
  }

  if (target.type === 'segment') {
    if (state.scene3D) {
      const segObj = state.segments.find((s) => s.id === target.id);
      if (segObj) {
        const next3D = {
          ...state.scene3D,
          edges: state.scene3D.edges.map((e) =>
            `seg3d_${e.id}` === target.id ||
            (e.from === segObj.from && e.to === segObj.to) ||
            (e.from === segObj.to && e.to === segObj.from)
              ? { ...e, hidden }
              : e
          ),
        };
        return project3DSceneTo2DState(next3D, state);
      }
    }
    return {
      ...state,
      segments: state.segments.map((s) =>
        s.id === target.id ? { ...s, hidden } : s
      ),
    };
  }

  if (target.type === 'circle') {
    return {
      ...state,
      circles: state.circles.map((c) =>
        c.id === target.id ? { ...c, hidden } : c
      ),
    };
  }

  if (target.type === 'polygon') {
    return {
      ...state,
      polygons: state.polygons.map((p) =>
        p.id === target.id ? { ...p, hidden } : p
      ),
    };
  }

  if (target.type === 'label') {
    return {
      ...state,
      labels: state.labels.map((l) =>
        l.id === target.id ? { ...l, hidden } : l
      ),
    };
  }

  if (target.type === 'edgeLabel') {
    return {
      ...state,
      edgeLabels: state.edgeLabels?.map((l) =>
        l.id === target.id ? { ...l, hidden } : l
      ),
    };
  }

  if (target.type === 'axes') {
    return {
      ...state,
      axes: state.axes?.map((a) =>
        a.id === target.id ? { ...a, hidden } : a
      ),
    };
  }

  if (target.type === 'plot') {
    return {
      ...state,
      plots: state.plots?.map((pl) =>
        pl.id === target.id ? { ...pl, hidden } : pl
      ),
    };
  }

  if (target.type === 'inequality') {
    return {
      ...state,
      inequalities: state.inequalities?.map((iq) =>
        iq.id === target.id ? { ...iq, hidden } : iq
      ),
    };
  }

  if (target.type === 'number_line') {
    return {
      ...state,
      numberLines: state.numberLines?.map((nl) =>
        nl.id === target.id ? { ...nl, hidden } : nl
      ),
    };
  }

  return state;
}

export function setTargetsHidden(
  state: TikzSceneState,
  targets: SelectableTarget[],
  hidden: boolean
): TikzSceneState {
  let next = state;
  for (const target of targets) {
    next = setTargetHidden(next, target, hidden);
  }
  return next;
}

export function unhideAllObjects(state: TikzSceneState): TikzSceneState {
  const nextBase: TikzSceneState = {
    ...state,
    points: state.points.map((p) => (p.hidden ? { ...p, hidden: false } : p)),
    segments: state.segments.map((s) => (s.hidden ? { ...s, hidden: false } : s)),
    circles: state.circles.map((c) => (c.hidden ? { ...c, hidden: false } : c)),
    polygons: state.polygons.map((p) => (p.hidden ? { ...p, hidden: false } : p)),
    labels: state.labels.map((l) => (l.hidden ? { ...l, hidden: false } : l)),
    edgeLabels: state.edgeLabels?.map((l) => (l.hidden ? { ...l, hidden: false } : l)),
    axes: state.axes?.map((a) => (a.hidden ? { ...a, hidden: false } : a)),
    plots: state.plots?.map((pl) => (pl.hidden ? { ...pl, hidden: false } : pl)),
    plotFills: state.plotFills?.map((pf) => (pf.hidden ? { ...pf, hidden: false } : pf)),
    inequalities: state.inequalities?.map((iq) => (iq.hidden ? { ...iq, hidden: false } : iq)),
    numberLines: state.numberLines?.map((nl) => (nl.hidden ? { ...nl, hidden: false } : nl)),
  };

  if (nextBase.scene3D) {
    const next3D = {
      ...nextBase.scene3D,
      points: nextBase.scene3D.points.map((p) =>
        p.hidden ? { ...p, hidden: false } : p
      ),
      edges: nextBase.scene3D.edges.map((e) =>
        e.hidden ? { ...e, hidden: false } : e
      ),
    };
    return project3DSceneTo2DState(next3D, nextBase);
  }
  return nextBase;
}

export function countHiddenObjects(state: TikzSceneState): number {
  let count = 0;
  for (const p of state.points) {
    if (p.hidden && !p.name.startsWith('_h') && p.constraint?.kind !== 'axes_proj') count++;
  }
  for (const s of state.segments)
    if (s.hidden && s.color.toLowerCase() !== '#ffffff') count++;
  for (const c of state.circles) if (c.hidden) count++;
  for (const p of state.polygons) if (p.hidden) count++;
  for (const l of state.labels) if (l.hidden) count++;
  for (const l of state.edgeLabels ?? []) if (l.hidden) count++;
  for (const a of state.axes ?? []) if (a.hidden) count++;
  for (const pl of state.plots ?? []) if (pl.hidden) count++;
  for (const pf of state.plotFills ?? []) if (pf.hidden) count++;
  for (const iq of state.inequalities ?? []) if (iq.hidden) count++;
  for (const nl of state.numberLines ?? []) if (nl.hidden) count++;
  return count;
}
