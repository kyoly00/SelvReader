import DOMPurify from 'dompurify';

export const VISUAL_LAYOUT_SELECTOR =
  '[data-d-component="box"],[data-d-component="grid"],[data-d-component="grid-item"],[data-d-component="row"],span[class*="Box-"]';

const VISUAL_STYLE_PROPERTY = /^(?:display|align-(?:content|items|self)|justify-(?:content|items|self)|flex(?:-direction|-wrap|-grow|-shrink|-basis)?|order|grid-(?:auto-(?:flow|columns|rows)|column(?:-start|-end)?|row(?:-start|-end)?|template-(?:columns|rows|areas))|(?:row-|column-)?gap|(?:margin|padding)(?:-(?:top|right|bottom|left))?|border(?:-(?:top|right|bottom|left))?(?:-(?:style|color|width|radius))?|box-(?:shadow|sizing)|background(?:-color|-image)?|(?:min-|max-)?(?:width|height)|font-(?:family|size|weight|style)|line-height|letter-spacing|color|text-(?:align|decoration|anchor)|white-space|overflow-wrap|vertical-align|opacity|fill(?:-opacity|-rule)?|stroke(?:-width|-opacity|-linecap|-linejoin|-dasharray)?|stop-(?:color|opacity)|dominant-baseline)$/;

export function sanitizeVisualMarkup(html: string, idPrefix?: string): string {
  const fragment = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'foreignObject', 'form', 'button', 'input',
      'textarea', 'link', 'meta', 'animate', 'animateTransform', 'animateMotion', 'set'],
    FORBID_ATTR: ['srcdoc', 'srcset'],
    RETURN_DOM_FRAGMENT: true,
  });
  const ids = new Map<string, string>();
  for (const element of fragment.querySelectorAll('[id]')) {
    const id = element.id;
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg') {
      element.removeAttribute('id');
    } else if (idPrefix) {
      const scoped = ids.get(id) ?? `${idPrefix}-${ids.size}`;
      ids.set(id, scoped);
      element.id = scoped;
    }
  }
  for (const element of fragment.querySelectorAll<HTMLElement | SVGElement>('*')) {
    if (element.style) {
      for (const name of Array.from(element.style)) {
        const value = element.style.getPropertyValue(name);
        if ((!VISUAL_STYLE_PROPERTY.test(name) && !/^border-(?:top|bottom)-(?:left|right)-radius$/.test(name))
          || /(?:url|(?:-webkit-)?image-set|image|element|paint|expression)\s*\(/i.test(value)) {
          element.style.removeProperty(name);
        }
      }
    }
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg') continue;
    for (const attribute of Array.from(element.attributes)) {
      if (/^(?:href|xlink:href)$/.test(attribute.name) && element.localName === 'use') {
        const ref = attribute.value;
        const id = ids.get(ref.slice(1));
        if (!ref.startsWith('#') || (idPrefix && !id)) element.removeAttribute(attribute.name);
        else if (id) attribute.value = `#${id}`;
      }
      if (!/url\s*\(/i.test(attribute.value)) continue;
      if (attribute.name === 'style') continue;
      const match = attribute.value.match(/^url\(\s*['"]?#([^'"\s)]+)['"]?\s*\)$/i);
      const id = match && ids.get(match[1]);
      if (!match || (idPrefix && !id)) element.removeAttribute(attribute.name);
      else if (id) attribute.value = `url(#${id})`;
    }
  }
  const container = document.createElement('div');
  container.append(fragment);
  return container.innerHTML;
}
