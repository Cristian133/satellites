import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  NgZone,
  OnDestroy,
  runInInjectionContext,
  signal,
  ViewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { DecimalPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { switchMap } from 'rxjs';
import type { Viewer } from 'cesium';

import { SatelliteService } from '../../../core/services/satellite.service';
import { PositionState, SatelliteState, PassSelection } from '../../../core/models/satellite.model';
import { PassesPanel } from '../passes-panel/passes-panel';
import { SatelliteSearch } from '../satellite-search/satellite-search';
import { PerformanceOverlay } from '../performance-overlay/performance-overlay';
import { SatelliteRadar } from '../satellite-radar/satellite-radar';
import { CesiumViewerService } from './cesium-viewer.service';

@Component({
  selector: 'app-satellite-map',
  imports: [DecimalPipe, DatePipe, FormsModule, PassesPanel, SatelliteSearch, PerformanceOverlay, SatelliteRadar],
  templateUrl: './satellite-map.html',
  styleUrl: './satellite-map.scss',
  providers: [CesiumViewerService],
})
export class SatelliteMap implements AfterViewInit, OnDestroy {
  @ViewChild('cesiumContainer', { static: true })
  private readonly containerRef!: ElementRef<HTMLDivElement>;

  private readonly service      = inject(SatelliteService);
  private readonly cesiumViewer = inject(CesiumViewerService);
  private readonly ngZone       = inject(NgZone);
  private readonly destroyRef   = inject(DestroyRef);
  private readonly injector     = inject(Injector);

  readonly noradId      = signal(25544);
  readonly posState     = signal<PositionState>({ data: null, error: null, loading: true });
  readonly tracking     = signal(true);
  readonly cesiumError  = signal<string | null>(null);
  readonly selectedPass  = signal<PassSelection | null>(null);
  readonly radarTab      = signal<'radar' | 'details'>('radar');
  readonly showSearch    = signal(false);
  readonly viewMode      = signal<'3d' | '2d'>('3d');

  get viewerInstance(): Viewer {
    return this.cesiumViewer.instance;
  }

  private firstSample = true;
  private pollCount = 0;

  // ─────────────────────────────────────────────────────────────────────────
  // Lifecycle
  // ─────────────────────────────────────────────────────────────────────────

  ngAfterViewInit(): void {
    // ── Cesium init (outside Angular zone to avoid triggering CD at 60 fps)
    this.ngZone.runOutsideAngular(() => {
      try {
        this.cesiumViewer.init(this.containerRef.nativeElement);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[SatelliteMap] Cesium init error:', err);
        // Re-enter zone to update the signal → Angular re-renders the error banner
        this.ngZone.run(() => this.cesiumError.set(msg));
      }
    });

    // ── Polling: called here so it starts right after the viewer is ready.
    //    startPolling() wraps the reactive chain in runInInjectionContext
    //    to provide the component injector explicitly.
    this.startPolling();
  }

  ngOnDestroy(): void {
    this.cesiumViewer.destroy();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Polling
  // ─────────────────────────────────────────────────────────────────────────

  private startPolling(): void {
    // Provide the component injector explicitly so the effect inside
    // toObservable() is tied to this component's lifetime.
    runInInjectionContext(this.injector, () => {
      toObservable(this.noradId)
        .pipe(
          switchMap((id) => {
            this.ngZone.runOutsideAngular(() => this.cesiumViewer.resetTrajectory());
            this.ngZone.run(() =>
              this.posState.set({ data: null, error: null, loading: true }),
            );
            this.firstSample = true;
            return this.service.pollPosition(id);
          }),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((state) => {
          this.ngZone.run(() => this.posState.set(state));
          if (state.data) {
            this.ngZone.runOutsideAngular(() => this.addSample(state.data!));
          }
        });
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Cesium orchestration (delegates entity/viewer work to CesiumViewerService)
  // ─────────────────────────────────────────────────────────────────────────

  private addSample(data: SatelliteState): void {
    // Reciclar la trayectoria cada 100 ticks (~5 minutos de polling) para evitar fugas de memoria y centrar el trazo
    this.pollCount++;
    if (this.pollCount >= 100) {
      this.pollCount = 0;
      this.cesiumViewer.resetTrajectory();
      this.cesiumViewer.preloadOrbit(data.tle.line1, data.tle.line2, new Date(data.propagation.timestamp));
    }

    this.cesiumViewer.addPositionSample(data);

    if (this.firstSample) {
      this.firstSample = false;
      this.cesiumViewer.preloadOrbit(data.tle.line1, data.tle.line2, new Date(data.propagation.timestamp));
      this.cesiumViewer.flyToOrTrack(data, this.tracking());
    }

    this.cesiumViewer.updateStarlinkSimulation(data, this.selectedPass());
  }

  toggleViewMode(): void {
    const next = this.viewMode() === '3d' ? '2d' : '3d';
    this.viewMode.set(next);
    this.ngZone.runOutsideAngular(() => this.cesiumViewer.setViewMode(next));
  }

  toggleTracking(): void {
    const next = !this.tracking();
    this.tracking.set(next);
    this.cesiumViewer.setTracking(next);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Template helpers
  // ─────────────────────────────────────────────────────────────────────────

  get geodetic()      { return this.posState().data?.state.geodetic ?? null; }
  get satelliteName() { return this.posState().data?.satellite.name  ?? null; }
  get lastUpdate() {
    const ts = this.posState().data?.propagation.timestamp;
    return ts ? new Date(ts) : null;
  }
  get isAscendingStarlink(): boolean {
    const data = this.posState().data;
    if (!data) return false;
    const name = data.satellite.name.toUpperCase();
    const alt = data.state.geodetic.alt_km;
    return name.includes('STARLINK') && alt < 450;
  }

  onNoradChange(raw: string | number): void {
    const id = parseInt(String(raw), 10);
    if (!isNaN(id) && id > 0) this.noradId.set(id);
  }

  openSearch(): void  { this.showSearch.set(true);  }
  closeSearch(): void { this.showSearch.set(false); }

  onSatelliteSelected(noradId: number): void {
    this.noradId.set(noradId);
    this.showSearch.set(false);
  }

  onPassSelected(sel: PassSelection | null): void {
    this.selectedPass.set(sel);
  }

  closePassDetail(): void {
    this.selectedPass.set(null);
  }

  private static readonly CARDINAL = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO'];

  azToCardinal(az: number): string {
    return SatelliteMap.CARDINAL[Math.round(az / 22.5) % 16]!;
  }

  formatDuration(s: number): string {
    const m   = Math.floor(s / 60);
    const sec = s % 60;
    return sec > 0 ? `${m}m ${sec}s` : `${m}m`;
  }

  passStatus(sel: PassSelection): 'upcoming' | 'active' | 'past' {
    const now  = Date.now();
    const rise = new Date(sel.pass.rise.time).getTime();
    const set  = new Date(sel.pass.set.time).getTime();
    if (now < rise) return 'upcoming';
    if (now <= set)  return 'active';
    return 'past';
  }

  countdown(sel: PassSelection): string {
    const now  = Date.now();
    const rise = new Date(sel.pass.rise.time).getTime();
    const set  = new Date(sel.pass.set.time).getTime();

    if (now < rise) {
      const diff = rise - now;
      const h = Math.floor(diff / 3_600_000);
      const m = Math.floor((diff % 3_600_000) / 60_000);
      const s = Math.floor((diff % 60_000) / 1_000);
      if (h > 0) return `en ${h}h ${m}m`;
      if (m > 0) return `en ${m}m ${s}s`;
      return `en ${s}s`;
    }
    if (now <= set) {
      const remaining = set - now;
      const m = Math.floor(remaining / 60_000);
      const s = Math.floor((remaining % 60_000) / 1_000);
      return m > 0 ? `termina en ${m}m ${s}s` : `termina en ${s}s`;
    }
    const elapsed = now - set;
    const h = Math.floor(elapsed / 3_600_000);
    const m = Math.floor((elapsed % 3_600_000) / 60_000);
    if (h > 0) return `hace ${h}h ${m}m`;
    return `hace ${m}m`;
  }

  elevationQuality(el: number): string {
    if (el >= 60) return 'excelente';
    if (el >= 30) return 'bueno';
    if (el >= 15) return 'bajo';
    return 'rasante';
  }
}
