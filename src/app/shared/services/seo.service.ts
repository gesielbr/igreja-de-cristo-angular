import { DOCUMENT } from '@angular/common';
import { Injectable, Renderer2, RendererFactory2, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

export interface PageSeo {
  title: string;
  description: string;
  path: string;
  image?: string;
  imageAlt?: string;
  noindex?: boolean;
  keywords?: string;
  revisitAfter?: string;
  twitterSite?: string;
  twitterCreator?: string;
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly titleService = inject(Title);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);
  private readonly renderer: Renderer2;

  private readonly baseUrl = 'https://www.igrejadecristo.net.br';
  private readonly defaultImage = `${this.baseUrl}/assets/img/og-image.png`;

  private readonly organizationId = `${this.baseUrl}/#organization`;
  private readonly websiteId = `${this.baseUrl}/#website`;

  constructor() {
    const rendererFactory = inject(RendererFactory2);
    this.renderer = rendererFactory.createRenderer(null, null);
  }

  update(c: PageSeo): void {
    this.clearPageJsonLd();

    const path = c.path.startsWith('/') ? c.path : `/${c.path}`;
    const url = `${this.baseUrl}${path}`;
    const image = c.image ?? this.defaultImage;
    const imageAlt = c.imageAlt ?? c.title;

    const robots = c.noindex
      ? 'noindex, follow'
      : 'index, follow, max-snippet:-1, max-image-preview:large';

    this.titleService.setTitle(c.title);

    this.setMeta('name', 'description', c.description);
    this.setMeta('name', 'robots', robots);
    this.setMeta('name', 'googlebot', robots);

    this.setOptionalMeta('name', 'keywords', c.keywords);
    this.setOptionalMeta('name', 'revisit-after', c.revisitAfter);

    // Open Graph
    this.setMeta('property', 'og:type', 'website');
    this.setMeta('property', 'og:site_name', 'Igreja de Cristo');
    this.setMeta('property', 'og:locale', 'pt_BR');
    this.setMeta('property', 'og:title', c.title);
    this.setMeta('property', 'og:description', c.description);
    this.setMeta('property', 'og:url', url);
    this.setMeta('property', 'og:image', image);
    this.setMeta('property', 'og:image:width', '1200');
    this.setMeta('property', 'og:image:height', '630');
    this.setMeta('property', 'og:image:alt', imageAlt);

    // Twitter Cards
    this.setMeta('name', 'twitter:card', 'summary_large_image');
    this.setMeta('name', 'twitter:title', c.title);
    this.setMeta('name', 'twitter:description', c.description);
    this.setMeta('name', 'twitter:image', image);

    this.setOptionalMeta('name', 'twitter:site', c.twitterSite);
    this.setOptionalMeta('name', 'twitter:creator', c.twitterCreator);

    this.setMeta('name', 'theme-color', '#163b67');
    this.setMeta('name', 'msapplication-TileColor', '#163b67');

    this.setCanonical(url);
  }

  /**
   * Chame uma vez no AppComponent (ou antes do setJsonLd da rota).
   * Só cria se ainda não existir, evitando reescrita desnecessária.
   */
  setGlobalJsonLd(): void {
    if (this.doc.getElementById('json-ld-global')) {
      return;
    }

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          '@id': this.organizationId,
          name: 'Igreja de Cristo',
          alternateName: ['Igreja de Cristo no Brasil', 'Comunidade Cristã Igreja de Cristo'],
          url: `${this.baseUrl}/`,
          logo: {
            '@type': 'ImageObject',
            url: `${this.baseUrl}/assets/img/novo-logo-white-300x120.webp`,
          },
          description:
            'Comunidades cristãs locais comprometidas com Jesus Cristo, o Evangelho e a Bíblia.',
          sameAs: [
            'https://www.instagram.com/igrejadecristogaropabasc/',
            'https://www.facebook.com/IgrejadeCristoCuritibaCentro',
            'https://www.youtube.com/@IgrejadeCristoCuritiba',
          ],
        },
        {
          '@type': 'WebSite',
          '@id': this.websiteId,
          name: 'Igreja de Cristo',
          alternateName: 'Igreja de Cristo no Brasil',
          url: `${this.baseUrl}/`,
          inLanguage: 'pt-BR',
          publisher: {
            '@id': this.organizationId,
          },
        },
      ],
    };

    this.setJsonLd(jsonLd, 'json-ld-global');
  }

  setJsonLd(data: object, id = 'json-ld-page'): void {
    let script = this.doc.getElementById(id) as HTMLScriptElement | null;

    if (!script) {
      script = this.renderer.createElement('script') as HTMLScriptElement;
      this.renderer.setAttribute(script, 'id', id);
      this.renderer.setAttribute(script, 'type', 'application/ld+json');
      this.renderer.setAttribute(script, 'data-seo-jsonld', 'true');
      this.renderer.appendChild(this.doc.head, script);
    }

    // No SSR e no browser, usar textContent evita problemas com innerHTML
    script.textContent = JSON.stringify(data);
  }

  clearJsonLd(id: string): void {
    const script = this.doc.getElementById(id);
    if (script?.getAttribute('data-seo-jsonld') === 'true') {
      this.renderer.removeChild(this.doc.head, script);
    }
  }

  clearPageJsonLd(): void {
    const scripts = this.doc.head.querySelectorAll<HTMLScriptElement>(
      'script[data-seo-jsonld="true"]:not(#json-ld-global)',
    );
    scripts.forEach((script) => this.renderer.removeChild(this.doc.head, script));
  }

  private setMeta(attribute: 'name' | 'property', key: string, content: string): void {
    this.meta.updateTag({ [attribute]: key, content });
  }

  private setOptionalMeta(attribute: 'name' | 'property', key: string, content?: string): void {
    if (content) {
      this.setMeta(attribute, key, content);
      return;
    }
    this.meta.removeTag(`${attribute}="${key}"`);
  }

  private setCanonical(url: string): void {
    let link = this.doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');

    if (!link) {
      link = this.renderer.createElement('link') as HTMLLinkElement;
      this.renderer.setAttribute(link, 'rel', 'canonical');
      this.renderer.appendChild(this.doc.head, link);
    }

    this.renderer.setAttribute(link, 'href', url);
  }
}
