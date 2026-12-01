import { Injectable, inject, isDevMode } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';

@Injectable({
  providedIn: 'root',
})
export class TrackingService {
  private router = inject(Router);

  private readonly COOKIE_NAME = 'idc_visitor_id';
  private readonly COOKIE_DAYS = 90;

  private initialized = false;
  private pageViewsInitialized = false;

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

  /**
   * Inicializa o DataLayer e o rastreamento global de cliques.
   */
  init(): void {
    if (this.initialized) return;

    this.initialized = true;

    window.dataLayer = window.dataLayer || [];

    const visitorId = this.getOrCreateVisitorId();

    if (isDevMode()) {
      console.log('DataLayer inicializado:', window.dataLayer);
    }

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
      .subscribe((event) => {
        const pageView = {
          event: 'page_view',
          visitor_id: this.getOrCreateVisitorId(),
          page_location: window.location.href,
          page_path: event.urlAfterRedirects,
          page_title: document.title,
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

    // [COMENTADO PARA TESTE] Gera o valor de page_section_title a partir do atributo ou do primeiro h1/h2 do container:
    // const pageSectionTitle =
    //   container?.getAttribute('data-tracking-section-title') ||
    //   container?.querySelector('h1, h2')?.textContent?.replace(/\s+/g, ' ').trim() ||
    //   undefined;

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

      page_section: pageSection,
      // [COMENTADO PARA TESTE] Propriedade enviada ao dataLayer nos eventos de clique:
      // page_section_title: pageSectionTitle,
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

      // element_id: element.id || undefined,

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
