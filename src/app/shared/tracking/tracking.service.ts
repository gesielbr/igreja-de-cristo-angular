import { Injectable, inject, isDevMode } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';

export interface GeoLocationData {
  user_city?: string;
  user_region?: string;
  user_country?: string;
}

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
  }
}

@Injectable({
  providedIn: 'root',
})
export class TrackingService {
  private router = inject(Router);

  private readonly COOKIE_NAME = 'idc_visitor_id';
  private readonly COOKIE_DAYS = 90;
  private readonly GEO_STORAGE_KEY = 'idc_geo_location';
  private readonly GEO_ENDPOINT = '/api/geo';
  private readonly GEO_FALLBACK_ENDPOINT = 'https://ipapi.co/json/';

  private initialized = false;
  private pageViewsInitialized = false;
  private geoFetchPromise: Promise<GeoLocationData> | null = null;
  private cachedGeo: GeoLocationData = {};

  /** Nome do evento do dataLayer por categoria de elemento (accordion é tratado à parte). */
  private readonly EVENT_BY_CATEGORY: Record<string, string> = {
    whatsapp: 'clique_no_whatsapp',
    phone: 'clique_no_telefone',
    email: 'clique_no_email',
    social: 'clique_no_social',
    cta: 'clique_no_cta',
    menu_item: 'clique_no_menu',
    link: 'clique_no_link',
    button: 'clique_no_botao',
  };

  /**
   * Recupera o visitor_id existente ou gera um novo UUID v4
   * armazenado em cookie por 90 dias.
   */
  private getOrCreateVisitorId(): string {
    const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + this.COOKIE_NAME + '=([^;]+)'));

    if (match) {
      return match[1];
    }

    const newUuid =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          });

    const expires = new Date(Date.now() + this.COOKIE_DAYS * 864e5).toUTCString();

    document.cookie = `${this.COOKIE_NAME}=${newUuid}; expires=${expires}; path=/; SameSite=Lax; Secure`;

    return newUuid;
  }

  private cleanGeoValue(value?: string): string | undefined {
    if (!value) return undefined;
    try {
      const decoded = decodeURIComponent(value).trim();
      return decoded || undefined;
    } catch {
      const trimmed = value.trim();
      return trimmed || undefined;
    }
  }

  private async fetchGeoFromUrl(url: string): Promise<GeoLocationData | null> {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      return null;
    }

    const raw = (await response.json()) as {
      city?: string;
      region?: string;
      region_code?: string;
      country?: string;
      country_code?: string;
      user_city?: string;
      user_region?: string;
      user_country?: string;
    };

    const normalized: GeoLocationData = {
      user_city: this.cleanGeoValue(raw.user_city || raw.city),
      user_region: this.cleanGeoValue(raw.user_region || raw.region_code || raw.region),
      user_country: this.cleanGeoValue(raw.user_country || raw.country_code || raw.country),
    };

    if (!normalized.user_city && !normalized.user_region && !normalized.user_country) {
      return null;
    }

    return normalized;
  }

  /**
   * Lê geolocalização salva na sessão ou consulta o endpoint /api/geo
   * (com fallback para API pública de GeoIP) e publica `geo_location_loaded` no dataLayer.
   */
  private async resolveGeoLocation(visitorId: string): Promise<GeoLocationData> {
    if (Object.keys(this.cachedGeo).length > 0) {
      return this.cachedGeo;
    }

    try {
      const fromStorage = sessionStorage.getItem(this.GEO_STORAGE_KEY);
      if (fromStorage) {
        const parsed = JSON.parse(fromStorage) as GeoLocationData;
        if (parsed && (parsed.user_city || parsed.user_region || parsed.user_country)) {
          this.cachedGeo = parsed;

          window.dataLayer?.push({
            event: 'geo_location_loaded',
            visitor_id: visitorId,
            ...this.cachedGeo,
          });

          return this.cachedGeo;
        }
      }
    } catch {
      // Ignora erro de acesso ao sessionStorage (ex.: modo restrito)
    }

    if (this.geoFetchPromise) {
      return this.geoFetchPromise;
    }

    this.geoFetchPromise = (async () => {
      try {
        let normalized: GeoLocationData | null = null;

        try {
          normalized = await this.fetchGeoFromUrl(this.GEO_ENDPOINT);
        } catch {
          normalized = null;
        }

        if (!normalized) {
          try {
            normalized = await this.fetchGeoFromUrl(this.GEO_FALLBACK_ENDPOINT);
          } catch {
            normalized = null;
          }
        }

        if (!normalized) {
          return {};
        }

        this.cachedGeo = normalized;

        try {
          sessionStorage.setItem(this.GEO_STORAGE_KEY, JSON.stringify(normalized));
        } catch {
          // Ignora erro ao gravar no sessionStorage
        }

        const geoEvent = {
          event: 'geo_location_loaded',
          visitor_id: visitorId,
          ...normalized,
        };

        if (isDevMode()) {
          console.log('GEO LOCATION:', geoEvent);
        }

        window.dataLayer?.push(geoEvent);

        return normalized;
      } catch (error) {
        if (isDevMode()) {
          console.warn('Falha ao obter geolocalização:', error);
        }
        return {};
      } finally {
        this.geoFetchPromise = null;
      }
    })();

    return this.geoFetchPromise;
  }

  /**
   * Permite atualizar manualmente a cidade caso venha de outro ponto
   * (ex.: seleção de cidade/unidade ou preenchimento de CEP).
   */
  setUserLocation(location: GeoLocationData, pushEvent = true): void {
    this.cachedGeo = {
      ...this.cachedGeo,
      ...location,
    };

    try {
      sessionStorage.setItem(this.GEO_STORAGE_KEY, JSON.stringify(this.cachedGeo));
    } catch {
      // Ignora erro ao gravar no sessionStorage
    }

    if (pushEvent) {
      const payload = {
        event: 'geo_location_updated',
        visitor_id: this.getOrCreateVisitorId(),
        ...this.cachedGeo,
      };

      if (isDevMode()) {
        console.log('GEO LOCATION UPDATED:', payload);
      }

      window.dataLayer?.push(payload);
    }
  }

  /**
   * Inicializa o DataLayer, busca a localização e inicia o rastreamento global de cliques.
   */
  init(): void {
    if (this.initialized) return;

    this.initialized = true;

    window.dataLayer = window.dataLayer || [];

    const visitorId = this.getOrCreateVisitorId();

    if (isDevMode()) {
      console.log('DataLayer inicializado:', window.dataLayer);
    }

    void this.resolveGeoLocation(visitorId);

    document.addEventListener(
      'click',
      (event: MouseEvent) => this.handleClick(event, visitorId),
      true,
    );
  }

  /**
   * Inicializa o rastreamento de Page Views
   * em todas as navegações do Angular Router.
   */
  initPageViews(): void {
    if (this.pageViewsInitialized) return;

    this.pageViewsInitialized = true;

    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(async (event) => {
        const visitorId = this.getOrCreateVisitorId();
        const geo = await this.resolveGeoLocation(visitorId);

        const pageView = {
          event: 'page_view',
          visitor_id: visitorId,
          page_location: window.location.href,
          page_path: event.urlAfterRedirects,
          page_title: document.title,
          ...geo,
        };

        if (isDevMode()) {
          console.log('PAGE VIEW:', pageView);
        }

        window.dataLayer?.push(pageView);
      });
  }

  /**
   * Converte texto em slug estável: "Nossa identidade" -> "nossa-identidade".
   */
  private slug(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
  }

  /**
   * Handler global de cliques: identifica seção, classifica o elemento
   * e publica um único evento no dataLayer.
   */
  private handleClick(event: MouseEvent, visitorId: string): void {
    const target = event.target;

    if (!(target instanceof Element)) return;

    const element = target.closest<HTMLElement>('button, a, [role="button"]');

    if (!element) return;

    // 1. Seção da página (id estável + título legível)
    const container = element.closest<HTMLElement>(
      '[data-tracking-section], app-section-container, [data-section]',
    );

    const rawSection =
      container?.getAttribute('data-tracking-section') ||
      container?.getAttribute('sectionid') ||
      container?.getAttribute('data-section') ||
      container?.id ||
      container?.tagName.toLowerCase();

    const pageSection = rawSection ? this.slug(rawSection) : 'unknown';

    // 2. Classificação do elemento
    const anchor = element instanceof HTMLAnchorElement ? element : null;

    let url: URL | null = null;
    try {
      url = anchor?.href ? new URL(anchor.href) : null;
    } catch {
      url = null;
    }

    const protocol = url?.protocol ?? '';
    const host = url?.hostname ?? '';
    const ariaExpanded = element.getAttribute('aria-expanded');

    const isAccordion =
      ariaExpanded !== null ||
      element.classList.contains('accordion-button') ||
      element.getAttribute('role') === 'tab';

    let category: string;

    if (/wa\.me|whatsapp\.com/i.test(host) || element.classList.contains('whatsapp-float')) {
      category = 'whatsapp';
    } else if (protocol === 'tel:') {
      category = 'phone';
    } else if (protocol === 'mailto:') {
      category = 'email';
    } else if (/(instagram|facebook|youtube)\.com$/i.test(host)) {
      category = 'social';
    } else if (isAccordion) {
      category = 'accordion';
    } else if (element.classList.contains('btn')) {
      category = 'cta';
    } else if (element.closest('nav')) {
      category = 'menu_item';
    } else if (anchor) {
      category = 'link';
    } else {
      category = 'button';
    }

    const isHttp = protocol.startsWith('http');

    // 3. Dados do evento (sem os campos que dependem do estado do accordion)
    const baseData = {
      visitor_id: visitorId,
      ...this.cachedGeo,

      page_section: pageSection,
      element_category: category,

      element_type: element.tagName.toLowerCase(),

      element_text:
        (
          element.getAttribute('aria-label') ||
          element.getAttribute('data-track-label') ||
          element.textContent ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 100) || undefined,

      // Sem query string (ex.: ?text= do wa.me) para reduzir cardinalidade.
      element_url: url ? (isHttp ? url.origin + url.pathname : anchor!.href) : undefined,
      link_domain: isHttp ? host : undefined,
    };

    // Accordion: espera o componente processar o clique e lê o estado REAL.
    // Remove element_url e link_domain para não poluírem abertura/fechamento de accordion.
    if (category === 'accordion') {
      const { element_url: _url, link_domain: _domain, ...accordionBaseData } = baseData;

      setTimeout(() => {
        const expanded = element.getAttribute('aria-expanded') === 'true';

        const eventData = {
          event: expanded ? 'abertura_accordion' : 'fechamento_accordion',
          ...accordionBaseData,
          accordion_state: expanded ? 'expanded' : 'collapsed',
        };

        if (isDevMode()) {
          console.log('TRACKING FINAL:', eventData);
        }

        window.dataLayer?.push(eventData);
      }, 50);

      return;
    }

    const eventData = {
      event: this.EVENT_BY_CATEGORY[category],
      ...baseData,
    };

    if (isDevMode()) {
      console.log('TRACKING FINAL:', eventData);
    }

    window.dataLayer?.push(eventData);
  }
}
