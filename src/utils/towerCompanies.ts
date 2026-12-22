import type {
  OperatorInfo,
  PhysicalTower,
  SiteHostConfidence,
  SiteHostInfo,
  SiteTenant,
} from '../types/telecom';

const INDIA_BRAND_ORDER = ['Jio', 'Airtel', 'Vi', 'BSNL'] as const;
const BRANDED_OPERATORS = new Set<string>(INDIA_BRAND_ORDER);

/**
 * Key used to collapse towers/PLMNs into one selectable operator at a site:
 * the brand for the four main Indian operators (so Airtel 404-10 and 405-51
 * count once) and the PLMN otherwise.
 */
export function operatorGroupKey(operator: OperatorInfo): string {
  return BRANDED_OPERATORS.has(operator.brand) ? `brand:${operator.brand}` : `plmn:${operator.key}`;
}

/**
 * Collapse the operators at a site into distinct current tenants. Retired
 * brands (Aircel, legacy Reliance, Idea, Vodafone, ...) are excluded, and
 * multiple PLMNs of one brand (e.g. Airtel 404-10 + 405-51) count once.
 */
export function collectSiteTenants(towers: PhysicalTower[]): SiteTenant[] {
  const tenants = new Map<string, SiteTenant>();
  for (const tower of towers) {
    const operator = tower.operator;
    if (operator.historical) continue;
    const key = operatorGroupKey(operator);
    if (tenants.has(key)) continue;
    tenants.set(key, {
      key,
      brand: operator.brand,
      name: operator.name,
      shortName: operator.shortName,
      color: operator.color,
    });
  }

  const order = (tenant: SiteTenant): number => {
    const index = INDIA_BRAND_ORDER.indexOf(tenant.brand as (typeof INDIA_BRAND_ORDER)[number]);
    return index === -1 ? INDIA_BRAND_ORDER.length : index;
  };

  return [...tenants.values()].sort((a, b) => order(a) - order(b));
}

export function describeHostConfidence(confidence: SiteHostConfidence | null): string {
  if (confidence === 'high') return 'High confidence';
  if (confidence === 'medium') return 'Medium confidence';
  if (confidence === 'low') return 'Low confidence';
  return 'Not inferred';
}

/**
 * Estimate the passive-infrastructure host of a physical site from its
 * tenancy mix.
 *
 * OpenCelliD and the cell records themselves never identify who owns or
 * operates the mast. These rules therefore produce an explicitly labelled
 * estimate, and return no named host when the tenancy mix is ambiguous rather
 * than guessing.
 */
export function inferSiteHost(towers: PhysicalTower[]): SiteHostInfo {
  const tenants = collectSiteTenants(towers);
  const tenantNames = tenants.map((tenant) => tenant.shortName);
  const hasBrand = (brand: string): boolean => tenants.some((tenant) => tenant.brand === brand);
  const count = tenants.length;

  if (count === 0) {
    return {
      companyId: 'unknown',
      name: null,
      source: 'none',
      confidence: null,
      tenants,
      reason: 'No current operator is reported at this location, so no tower host can be inferred.',
    };
  }

  // Airtel + Vi is the signature tenancy pair of Indus Towers (the merged
  // Bharti Infratel and Vodafone Idea tower company).
  if (hasBrand('Airtel') && hasBrand('Vi')) {
    const others = tenantNames.filter((name) => name !== 'Airtel' && name !== 'Vi');
    return {
      companyId: 'indus',
      name: 'Indus Towers',
      source: 'inferred',
      confidence: 'high',
      tenants,
      reason:
        `Airtel and Vi both report cells here${others.length > 0 ? `, alongside ${others.join(' and ')}` : ''}. ` +
        'Indus Towers — the merged Bharti Infratel and Vodafone Idea tower company — hosts both anchor tenants, making it the most likely host.',
    };
  }

  if (count === 1) {
    const tenant = tenants[0];
    if (tenant.brand === 'Jio') {
      return {
        companyId: 'jio-altius',
        name: 'Jio / Summit Digitel (Altius)',
        source: 'inferred',
        confidence: 'medium',
        tenants,
        reason:
          'Only Jio is reported here. Jio sites are typically on Jio infrastructure or Summit Digitel (now part of Brookfield-backed Altius), so this is a tenancy-based estimate.',
      };
    }
    if (tenant.brand === 'Airtel' || tenant.brand === 'Vi') {
      return {
        companyId: 'indus',
        name: 'Indus Towers',
        source: 'inferred',
        confidence: 'low',
        tenants,
        reason:
          `Only ${tenant.shortName} is reported here. Indus Towers is the most common host for ${tenant.shortName}, ` +
          'but a single tenant does not prove ownership — operator-owned rooftops and other towercos are possible.',
      };
    }
    if (tenant.brand === 'BSNL') {
      return {
        companyId: 'bsnl',
        name: 'BSNL (operator-owned)',
        source: 'inferred',
        confidence: 'medium',
        tenants,
        reason:
          'Only BSNL is reported here. BSNL is a state operator that largely uses its own masts and buildings, though some sites are shared.',
      };
    }
    return {
      companyId: 'unknown',
      name: null,
      source: 'none',
      confidence: null,
      tenants,
      reason: `Only ${tenant.shortName} is reported here; there is not enough tenancy information to infer a tower host.`,
    };
  }

  return {
    companyId: 'unknown',
    name: null,
    source: 'none',
    confidence: null,
    tenants,
    reason:
      `${count} operators share this mast (${tenantNames.join(', ')}), but that tenancy mix does not uniquely identify the tower company. ` +
      'It could be an independent towerco (Indus, Altius/ATC, GTL) or an operator-owned build.',
  };
}
