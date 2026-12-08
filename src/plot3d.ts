import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Viewport } from "./viewport";
import { expandStepPoints } from "./series";
import { lightenGraphColor } from "./graph-colors";

export type Plot3DExpression = {
  id: string;
  color: string;
  visible: boolean;
  plane?: "xy" | "xz" | "yz";
  independentVariable?: "x" | "y";
  vector?: { x: number; y: number };
  vector3?: {
    from: { x: number; y: number; z: number };
    to: { x: number; y: number; z: number };
  };
  transformedVector?: { x: number; y: number };
  point?: { x: number; y: number };
  point3?: { x: number; y: number; z: number };
  showLabel?: boolean;
  label?: string;
  tableSeries?: Array<{
    points: Array<{ x: number; y: number }>;
    visible: boolean;
    showLines: boolean;
    showPoints: boolean;
    color?: string;
    xErrors?: number[];
    yErrors?: number[];
    plotType?: "LINE" | "STEP" | "STEM";
    stepWhere?: "PRE" | "POST" | "MID";
  }>;
};

export type Plot3DSample = {
  samples?: Float64Array;
  path?: Float64Array;
  surface?: {
    xValues: Float64Array;
    yValues: Float64Array;
    zValues: Float64Array;
    columns: number;
    rows: number;
  };
};

export type Plot3DAxes = {
  xLogScale: boolean;
  yLogScale: boolean;
  zLogScale: boolean;
};

function axisValue(value: number, logarithmic: boolean): number {
  return logarithmic ? (value > 0 ? Math.log10(value) : Number.NaN) : value;
}

function planePoint(
  x: number,
  y: number,
  plane: "xy" | "xz" | "yz",
  axes: Plot3DAxes,
  zScale = 1,
): THREE.Vector3 {
  if (plane === "xz") {
    return new THREE.Vector3(
      axisValue(x, axes.xLogScale),
      0,
      axisValue(y, axes.zLogScale) * zScale,
    );
  }
  if (plane === "yz") {
    return new THREE.Vector3(
      0,
      axisValue(x, axes.yLogScale),
      axisValue(y, axes.zLogScale) * zScale,
    );
  }
  return new THREE.Vector3(
    axisValue(x, axes.xLogScale),
    axisValue(y, axes.yLogScale),
    0,
  );
}

function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) material.dispose();
    } else if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
    }
  });
}

function setMaterialOpacity(material: THREE.Material | THREE.Material[], opacity: number): void {
  const materials = Array.isArray(material) ? material : [material];
  for (const entry of materials) {
    entry.transparent = opacity < 1;
    entry.opacity = opacity;
    entry.needsUpdate = true;
  }
}

function makeLine(points: THREE.Vector3[], color: string, opacity = 1): THREE.Group | undefined {
  const group = new THREE.Group();
  let segment: THREE.Vector3[] = [];
  const addSegment = () => {
    if (segment.length >= 2) {
      const geometry = new THREE.BufferGeometry().setFromPoints(segment);
      const material = new THREE.LineBasicMaterial({
        color,
        transparent: opacity < 1,
        opacity,
      });
      group.add(new THREE.Line(geometry, material));
    }
    segment = [];
  };
  for (const point of points) {
    if ([point.x, point.y, point.z].every(Number.isFinite)) segment.push(point);
    else addSegment();
  }
  addSegment();
  return group.children.length ? group : undefined;
}

function makeLineSegments(
  segments: Array<[THREE.Vector3, THREE.Vector3]>,
  color: string,
): THREE.LineSegments | undefined {
  const points = segments
    .filter(([start, end]) =>
      [start.x, start.y, start.z, end.x, end.y, end.z].every(Number.isFinite),
    )
    .flatMap(([start, end]) => [start, end]);
  if (points.length === 0) return undefined;
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({ color });
  return new THREE.LineSegments(geometry, material);
}

function makeLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 48;
  const context = canvas.getContext("2d");
  if (context) {
    context.font = "28px system-ui, sans-serif";
    context.fillStyle = color;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, canvas.width / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }),
  );
  sprite.scale.set(0.75, 0.38, 1);
  return sprite;
}

export class Plot3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 2000);
  private readonly controls: OrbitControls;
  private readonly timer = new THREE.Timer();
  private readonly resizeObserver: ResizeObserver;
  private readonly axesGroup = new THREE.Group();
  private readonly graphGroup = new THREE.Group();
  private viewport: Viewport = { xMin: -10, xMax: 10, yMin: -6, yMax: 6 };
  private plane: "xy" | "xz" | "yz" = "xy";
  private axes: Plot3DAxes = { xLogScale: false, yLogScale: false, zLogScale: false };
  private zScale = 1;
  private zRangeMin = -5;
  private zRangeMax = 5;
  private zBounds: { zMin?: number; zMax?: number } | undefined;
  private cameraInitialized = false;
  private readonly graphCenter = new THREE.Vector3();
  private cameraDistance = 22;
  private expressions: Plot3DExpression[] = [];
  private samples = new Map<string, Plot3DSample>();
  private darkMode = false;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor("#fbfcf9");
    this.renderer.domElement.setAttribute("role", "img");
    this.renderer.domElement.setAttribute("aria-label", "Three-dimensional graph. Drag to orbit and scroll to zoom.");
    this.container.replaceChildren(this.renderer.domElement);
    this.scene.background = new THREE.Color("#fbfcf9");
    this.scene.add(
      new THREE.AmbientLight(0xffffff, 1.15),
      this.axesGroup,
      this.graphGroup,
    );
    const light = new THREE.DirectionalLight(0xffffff, 2.2);
    light.position.set(-5, -8, 14);
    this.scene.add(light);

    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(13, -17, 12);
    this.controls.update();
    this.timer.connect(document);
    this.renderer.setAnimationLoop(() => {
      this.timer.update();
      this.controls.update(this.timer.getDelta());
      this.renderer.render(this.scene, this.camera);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  setGraph(
    expressions: Plot3DExpression[],
    samples: Map<string, Plot3DSample>,
    viewport: Viewport,
    plane: "xy" | "xz" | "yz",
    axes: Plot3DAxes,
    zBounds?: { zMin?: number; zMax?: number },
  ): void {
    this.expressions = expressions;
    this.samples = samples;
    this.viewport = viewport;
    this.plane = plane;
    this.axes = axes;
    this.zBounds = zBounds;
    this.updateZScale();
    this.drawAxes();
    this.drawExpressions();
    const xCenter = this.axes.xLogScale
      ? Math.sqrt(this.viewport.xMin * this.viewport.xMax)
      : (this.viewport.xMin + this.viewport.xMax) / 2;
    const yCenter = this.axes.yLogScale
      ? Math.sqrt(this.viewport.yMin * this.viewport.yMax)
      : (this.viewport.yMin + this.viewport.yMax) / 2;
    this.graphCenter.set(
      axisValue(xCenter, this.axes.xLogScale),
      axisValue(yCenter, this.axes.yLogScale),
      (this.zRangeMin + this.zRangeMax) / 2,
    );
    const xSpan =
      axisValue(this.viewport.xMax, this.axes.xLogScale) -
      axisValue(this.viewport.xMin, this.axes.xLogScale);
    const ySpan =
      axisValue(this.viewport.yMax, this.axes.yLogScale) -
      axisValue(this.viewport.yMin, this.axes.yLogScale);
    const extent = Math.max(xSpan, ySpan, this.zRangeMax - this.zRangeMin, 6);
    this.cameraDistance =
      (extent / (2 * Math.tan(THREE.MathUtils.degToRad(42) / 2))) * 1.2;
    if (!this.cameraInitialized && this.graphGroup.children.length > 0) {
      this.controls.target.copy(this.graphCenter);
      this.camera.position
        .set(13, -17, 12)
        .normalize()
        .multiplyScalar(this.cameraDistance)
        .add(this.graphCenter);
      this.controls.update();
      this.cameraInitialized = true;
    }
  }

  setDarkMode(dark: boolean): void {
    if (this.darkMode === dark) return;
    this.darkMode = dark;
    const background = dark ? "#14262b" : "#fbfcf9";
    this.renderer.setClearColor(background);
    this.scene.background = new THREE.Color(background);
    this.drawAxes();
    this.drawExpressions();
  }

  private graphColor(color: string): string {
    return this.darkMode ? lightenGraphColor(color) : color;
  }

  resize(): void {
    const { width, height } = this.container.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  zoom(factor: number): void {
    this.camera.position
      .sub(this.controls.target)
      .multiplyScalar(factor)
      .add(this.controls.target);
    this.controls.update();
  }

  getCameraState(): {
    position: [number, number, number];
    target: [number, number, number];
  } {
    return {
      position: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      target: [this.controls.target.x, this.controls.target.y, this.controls.target.z],
    };
  }

  setCameraState(state: {
    position: [number, number, number];
    target: [number, number, number];
  }): void {
    const components = [...state.position, ...state.target];
    if (
      !components.every((component) => Number.isFinite(component) && Math.abs(component) <= 2_000) ||
      state.position.every((component, index) => component === state.target[index])
    ) {
      throw new Error("The 3D camera position and target must be finite and distinct.");
    }
    this.camera.position.set(...state.position);
    this.controls.target.set(...state.target);
    this.cameraInitialized = true;
    this.controls.update();
  }

  resetView(): void {
    this.controls.target.copy(this.graphCenter);
    this.camera.position
      .set(13, -17, 12)
      .normalize()
      .multiplyScalar(this.cameraDistance)
      .add(this.graphCenter);
    this.controls.update();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.controls.dispose();
    this.timer.dispose();
    this.resizeObserver.disconnect();
    disposeObject(this.axesGroup);
    disposeObject(this.graphGroup);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private updateZScale(): void {
    let zMin = Number.POSITIVE_INFINITY;
    let zMax = Number.NEGATIVE_INFINITY;
    const includeZ = (value: number) => {
      const mapped = axisValue(value, this.axes.zLogScale);
      if (!Number.isFinite(mapped)) return;
      zMin = Math.min(zMin, mapped);
      zMax = Math.max(zMax, mapped);
    };
    for (const sample of this.samples.values()) {
      for (const value of sample.surface?.zValues ?? []) {
        includeZ(value);
      }
    }
    for (const expression of this.expressions) {
      if (!expression.visible) continue;
      if (expression.point3) includeZ(expression.point3.z);
      if (expression.vector3) {
        includeZ(expression.vector3.from.z);
        includeZ(expression.vector3.to.z);
      }
    }
    const viewZMin = this.zBounds?.zMin;
    const viewZMax = this.zBounds?.zMax;
    const mappedViewMin =
      viewZMin === undefined ? undefined : axisValue(viewZMin, this.axes.zLogScale);
    const mappedViewMax =
      viewZMax === undefined ? undefined : axisValue(viewZMax, this.axes.zLogScale);
    if (!Number.isFinite(zMin) || !Number.isFinite(zMax)) {
      if (
        mappedViewMin !== undefined &&
        mappedViewMax !== undefined &&
        Number.isFinite(mappedViewMin) &&
        Number.isFinite(mappedViewMax) &&
        mappedViewMin < mappedViewMax
      ) {
        zMin = mappedViewMin;
        zMax = mappedViewMax;
      } else {
        this.zScale = 1;
        this.zRangeMin = this.axes.zLogScale ? -1 : -5;
        this.zRangeMax = this.axes.zLogScale ? 2 : 5;
        return;
      }
    }
    if (!this.axes.zLogScale) {
      zMin = Math.min(0, zMin);
      zMax = Math.max(0, zMax);
    }
    const xSpan =
      axisValue(this.viewport.xMax, this.axes.xLogScale) -
      axisValue(this.viewport.xMin, this.axes.xLogScale);
    const ySpan =
      axisValue(this.viewport.yMax, this.axes.yLogScale) -
      axisValue(this.viewport.yMin, this.axes.yLogScale);
    const zSpan = Math.max(0.001, zMax - zMin);
    const targetSpan = Math.max(1, xSpan, ySpan);
    this.zScale = zSpan > targetSpan ? targetSpan / zSpan : 1;
    const padding = Math.max(0.1, zSpan * 0.06);
    this.zRangeMin =
      (mappedViewMin !== undefined && Number.isFinite(mappedViewMin)
        ? mappedViewMin
        : zMin - padding) * this.zScale;
    this.zRangeMax =
      (mappedViewMax !== undefined && Number.isFinite(mappedViewMax)
        ? mappedViewMax
        : zMax + padding) * this.zScale;
  }

  private drawAxes(): void {
    disposeObject(this.axesGroup);
    this.axesGroup.clear();
    const xMin = axisValue(this.viewport.xMin, this.axes.xLogScale);
    const xMax = axisValue(this.viewport.xMax, this.axes.xLogScale);
    const yMin = axisValue(this.viewport.yMin, this.axes.yLogScale);
    const yMax = axisValue(this.viewport.yMax, this.axes.yLogScale);
    if (![xMin, xMax, yMin, yMax].every(Number.isFinite)) return;
    const zMin = this.zRangeMin;
    const zMax = this.zRangeMax;
    const divisions = 10;
    const horizontalLabel = this.plane === "yz" ? "y" : "x";
    const verticalLabel = this.plane === "xy" ? "y" : "z";
    const horizontalColor = this.graphColor(horizontalLabel === "x" ? "#bc5650" : "#478963");
    const verticalColor = this.graphColor(verticalLabel === "y" ? "#478963" : "#3d75a6");
    const gridPoint = (horizontal: number, vertical: number) =>
      planePoint(horizontal, vertical, this.plane, this.axes, this.zScale);

    for (let index = 0; index <= divisions; index += 1) {
      const horizontal = this.viewport.xMin +
        ((this.viewport.xMax - this.viewport.xMin) * index) / divisions;
      const vertical = this.viewport.yMin +
        ((this.viewport.yMax - this.viewport.yMin) * index) / divisions;
      const xGrid = makeLine(
        [gridPoint(horizontal, this.viewport.yMin), gridPoint(horizontal, this.viewport.yMax)],
        this.darkMode ? "#2a4045" : "#dfe6e2",
      );
      const yGrid = makeLine(
        [gridPoint(this.viewport.xMin, vertical), gridPoint(this.viewport.xMax, vertical)],
        this.darkMode ? "#2a4045" : "#dfe6e2",
      );
      if (xGrid) this.axesGroup.add(xGrid);
      if (yGrid) this.axesGroup.add(yGrid);
    }

    const horizontalAxis = this.viewport.yMin <= 0 && this.viewport.yMax >= 0
      ? 0
      : this.viewport.yMin;
    const verticalAxis = this.viewport.xMin <= 0 && this.viewport.xMax >= 0
      ? 0
      : this.viewport.xMin;
    const axes = [
      {
        points: [
          gridPoint(this.viewport.xMin, horizontalAxis),
          gridPoint(this.viewport.xMax, horizontalAxis),
        ],
        color: horizontalColor,
        label: horizontalLabel,
        position: gridPoint(this.viewport.xMax, horizontalAxis),
      },
      {
        points: [
          gridPoint(verticalAxis, this.viewport.yMin),
          gridPoint(verticalAxis, this.viewport.yMax),
        ],
        color: verticalColor,
        label: verticalLabel,
        position: gridPoint(verticalAxis, this.viewport.yMax),
      },
      {
        points: this.plane === "xy"
          ? [
              new THREE.Vector3(0, 0, zMin),
              new THREE.Vector3(0, 0, zMax),
            ]
          : this.plane === "xz"
            ? [
                new THREE.Vector3(0, yMin, 0),
                new THREE.Vector3(0, yMax, 0),
              ]
            : [
                new THREE.Vector3(xMin, 0, 0),
                new THREE.Vector3(xMax, 0, 0),
              ],
        color: this.graphColor(this.plane === "xy"
          ? "#3d75a6"
          : this.plane === "xz"
            ? "#478963"
            : "#bc5650"),
        label: this.plane === "xy" ? "z" : this.plane === "xz" ? "y" : "x",
        position: this.plane === "xy"
          ? new THREE.Vector3(0, 0, zMax)
          : this.plane === "xz"
            ? new THREE.Vector3(0, yMax, 0)
            : new THREE.Vector3(xMax, 0, 0),
      },
    ];
    for (const axis of axes) {
      const line = makeLine(axis.points, axis.color, 0.95);
      if (line) this.axesGroup.add(line);
      const label = makeLabel(axis.label, axis.color);
      label.position.copy(axis.position);
      this.axesGroup.add(label);
    }
  }

  private drawExpressions(): void {
    disposeObject(this.graphGroup);
    this.graphGroup.clear();
    for (const expression of this.expressions) {
      if (!expression.visible) continue;
      const sample = this.samples.get(expression.id);
      const color = this.graphColor(expression.color);
      if (sample?.surface) this.drawSurface(sample.surface, color);
      if (sample?.samples) {
        const curvePlane = expression.plane ?? this.plane;
        const firstAxisLog = curvePlane === "yz" ? this.axes.yLogScale : this.axes.xLogScale;
        const secondAxisLog = curvePlane === "xy" ? this.axes.yLogScale : this.axes.zLogScale;
        const rangeMin =
          expression.independentVariable === "y" ? this.viewport.yMin : this.viewport.xMin;
        const rangeMax =
          expression.independentVariable === "y" ? this.viewport.yMax : this.viewport.xMax;
        const logarithmic =
          expression.independentVariable === "y" ? secondAxisLog : firstAxisLog;
        const points = Array.from(sample.samples, (value, index) => {
          const progress = index / Math.max(1, sample.samples!.length - 1);
          const input = logarithmic
            ? 10 ** (Math.log10(rangeMin) + (Math.log10(rangeMax) - Math.log10(rangeMin)) * progress)
            : rangeMin + (rangeMax - rangeMin) * progress;
          const x = expression.independentVariable === "y" ? value : input;
          const y = expression.independentVariable === "y" ? input : value;
          return planePoint(x, y, curvePlane, this.axes, this.zScale);
        });
        const line = makeLine(points, color, 1);
        if (line) this.graphGroup.add(line);
      }
      if (sample?.path) {
        const points: THREE.Vector3[] = [];
        for (let index = 0; index + 1 < sample.path.length; index += 2) {
          points.push(
            planePoint(
              sample.path[index],
              sample.path[index + 1],
              expression.plane ?? this.plane,
              this.axes,
              this.zScale,
            ),
          );
        }
        const line = makeLine(points, color, 1);
        if (line) this.graphGroup.add(line);
      }
      if (expression.vector) {
        this.drawVector(expression.vector, color, expression.plane ?? this.plane);
        if (expression.transformedVector) {
          this.drawVector(
            expression.transformedVector,
            color,
            expression.plane ?? this.plane,
            0.45,
          );
        }
      }
      if (expression.vector3) {
        this.drawVector3(expression.vector3, color);
        if (expression.showLabel) {
          const label = makeLabel(expression.label ?? expression.id, color);
          label.position.copy(this.point3(expression.vector3.to));
          this.graphGroup.add(label);
        }
      }
      if (expression.point) {
        const point = planePoint(
          expression.point.x,
          expression.point.y,
          expression.plane ?? this.plane,
          this.axes,
          this.zScale,
        );
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(0.08, 12, 8),
          new THREE.MeshStandardMaterial({ color }),
        );
        sphere.position.copy(point);
        this.graphGroup.add(sphere);
      }
      if (expression.point3) {
        const point = this.point3(expression.point3);
        if (![point.x, point.y, point.z].every(Number.isFinite)) continue;
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 12, 8),
          new THREE.MeshStandardMaterial({ color }),
        );
        sphere.position.copy(point);
        this.graphGroup.add(sphere);
        if (expression.showLabel) {
          const label = makeLabel(expression.label ?? expression.id, color);
          label.position.copy(point).add(new THREE.Vector3(0.15, 0.15, 0.15));
          this.graphGroup.add(label);
        }
      }
      for (const series of expression.tableSeries ?? []) {
        if (!series.visible) continue;
        const color = this.graphColor(series.color ?? expression.color);
        const plotType = series.plotType ?? "LINE";
        if (series.xErrors || series.yErrors) {
          const errors: Array<[THREE.Vector3, THREE.Vector3]> = [];
          for (const [index, point] of series.points.entries()) {
            const xError = series.xErrors?.[index] ?? 0;
            const yError = series.yErrors?.[index] ?? 0;
            if (xError > 0) {
              errors.push([
                planePoint(
                  point.x - xError,
                  point.y,
                  expression.plane ?? this.plane,
                  this.axes,
                  this.zScale,
                ),
                planePoint(
                  point.x + xError,
                  point.y,
                  expression.plane ?? this.plane,
                  this.axes,
                  this.zScale,
                ),
              ]);
            }
            if (yError > 0) {
              errors.push([
                planePoint(
                  point.x,
                  point.y - yError,
                  expression.plane ?? this.plane,
                  this.axes,
                  this.zScale,
                ),
                planePoint(
                  point.x,
                  point.y + yError,
                  expression.plane ?? this.plane,
                  this.axes,
                  this.zScale,
                ),
              ]);
            }
          }
          const bars = makeLineSegments(errors, color);
          if (bars) this.graphGroup.add(bars);
        }
        const plane = expression.plane ?? this.plane;
        const points = series.points.map((point) =>
          planePoint(point.x, point.y, plane, this.axes, this.zScale),
        );
        if (plotType === "STEM") {
          const valueAxisIsLog = plane === "xy"
            ? this.axes.yLogScale
            : this.axes.zLogScale;
          const baseline = valueAxisIsLog ? 1 : 0;
          const stems = series.points.map((point) => [
            planePoint(point.x, baseline, plane, this.axes, this.zScale),
            planePoint(point.x, point.y, plane, this.axes, this.zScale),
          ] as [THREE.Vector3, THREE.Vector3]);
          const stemLines = makeLineSegments(stems, color);
          if (stemLines) this.graphGroup.add(stemLines);
        } else if (series.showLines) {
          const linePoints = plotType === "STEP"
            ? expandStepPoints(series.points, series.stepWhere)
            : series.points;
          const plottedPoints = linePoints.map((point) =>
            planePoint(point.x, point.y, plane, this.axes, this.zScale),
          );
          const line = makeLine(plottedPoints, color);
          if (line) this.graphGroup.add(line);
        }
        if (series.showPoints) {
          for (const point of points) {
            if (![point.x, point.y, point.z].every(Number.isFinite)) continue;
            const sphere = new THREE.Mesh(
              new THREE.SphereGeometry(0.055, 8, 6),
              new THREE.MeshStandardMaterial({ color }),
            );
            sphere.position.copy(point);
            this.graphGroup.add(sphere);
          }
        }
      }
    }
  }

  private drawSurface(
    surface: NonNullable<Plot3DSample["surface"]>,
    color: string,
  ): void {
    const positions: number[] = [];
    const pointAt = (column: number, row: number): THREE.Vector3 | undefined => {
      const z = surface.zValues[row * surface.columns + column];
      if (!Number.isFinite(z)) return undefined;
      return new THREE.Vector3(
        axisValue(surface.xValues[column], this.axes.xLogScale),
        axisValue(surface.yValues[row], this.axes.yLogScale),
        axisValue(z, this.axes.zLogScale) * this.zScale,
      );
    };
    const addTriangle = (a: THREE.Vector3 | undefined, b: THREE.Vector3 | undefined, c: THREE.Vector3 | undefined) => {
      if (!a || !b || !c) return;
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    };
    for (let row = 0; row + 1 < surface.rows; row += 1) {
      for (let column = 0; column + 1 < surface.columns; column += 1) {
        const a = pointAt(column, row);
        const b = pointAt(column + 1, row);
        const c = pointAt(column, row + 1);
        const d = pointAt(column + 1, row + 1);
        addTriangle(a, b, d);
        addTriangle(a, d, c);
      }
    }
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color,
      side: THREE.DoubleSide,
      roughness: 0.68,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
    });
    this.graphGroup.add(new THREE.Mesh(geometry, material));
  }

  private drawVector(
    value: { x: number; y: number },
    color: string,
    plane: "xy" | "xz" | "yz",
    opacity = 1,
  ): void {
    const direction = planePoint(value.x, value.y, plane, this.axes, this.zScale);
    if (![direction.x, direction.y, direction.z].every(Number.isFinite)) return;
    const length = direction.length();
    if (length <= 0) return;
    const arrow = new THREE.ArrowHelper(
      direction.clone().normalize(),
      new THREE.Vector3(0, 0, 0),
      length,
      color,
      Math.min(0.25, length * 0.18),
      Math.min(0.16, length * 0.12),
    );
    setMaterialOpacity(arrow.line.material, opacity);
    setMaterialOpacity(arrow.cone.material, opacity);
    this.graphGroup.add(arrow);
  }

  private point3(point: { x: number; y: number; z: number }): THREE.Vector3 {
    return new THREE.Vector3(
      axisValue(point.x, this.axes.xLogScale),
      axisValue(point.y, this.axes.yLogScale),
      axisValue(point.z, this.axes.zLogScale) * this.zScale,
    );
  }

  private drawVector3(
    vector: NonNullable<Plot3DExpression["vector3"]>,
    color: string,
  ): void {
    const from = this.point3(vector.from);
    const to = this.point3(vector.to);
    if (![from.x, from.y, from.z, to.x, to.y, to.z].every(Number.isFinite)) return;
    const direction = to.clone().sub(from);
    const length = direction.length();
    if (length <= 0) return;
    this.graphGroup.add(
      new THREE.ArrowHelper(
        direction.normalize(),
        from,
        length,
        color,
        Math.min(0.25, length * 0.18),
        Math.min(0.16, length * 0.12),
      ),
    );
  }
}
