export interface DiagnosticPolicy {
  productionCapture?: string;
  insecureLoopbackTest?: string;
  hostname?: string;
}

/** Compile-time opt-in alone never authorizes a public production page. */
export function diagnosticBuildEnabled(buildMode: string | undefined, policy: DiagnosticPolicy = {}) {
  return buildMode === "development" || (buildMode === "production" &&
    policy.productionCapture === "1" && policy.insecureLoopbackTest === "1");
}

/** Query flags are explicit opt-ins; duplicate values and unknown hosts fail closed. */
export function developerViewFlags(search: string, buildMode: string | undefined, policy: DiagnosticPolicy = {}) {
  const allowed = diagnosticBuildEnabled(buildMode, policy) && (buildMode === "development" ||
    policy.hostname === "localhost" || policy.hostname === "127.0.0.1" || policy.hostname === "[::1]");
  if (!allowed) return { performancePanel: false, hideHud: false };
  const query = new URLSearchParams(search);
  const exact = (key: string, value: string) => {
    const values = query.getAll(key);
    return values.length === 1 && values[0] === value;
  };
  return { performancePanel: exact("perf", "1"), hideHud: exact("hud", "0") };
}

export function configuredDiagnosticBuildEnabled() {
  return diagnosticBuildEnabled(process.env.NODE_ENV, {
    productionCapture: process.env.NEXT_PUBLIC_FLUFFA_LOCAL_PERF_CAPTURE,
    insecureLoopbackTest: process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST,
  });
}

/** Empty server snapshot keeps query-driven presentation out of SSR/hydration. */
export function developerViewForHref(href: string, buildMode: string | undefined, policy: DiagnosticPolicy = {}) {
  let url: URL;
  try { url = new URL(href); } catch { return { performancePanel: false, hideHud: false }; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return { performancePanel: false, hideHud: false };
  }
  return developerViewFlags(url.search, buildMode, { ...policy, hostname: url.hostname });
}

export function configuredDeveloperView(href: string) {
  return developerViewForHref(href, process.env.NODE_ENV, {
    productionCapture: process.env.NEXT_PUBLIC_FLUFFA_LOCAL_PERF_CAPTURE,
    insecureLoopbackTest: process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST,
  });
}

/** Retain existing development lab metrics without requiring the panel query. */
export function rendererInstrumentationEnabled(href: string, buildMode: string | undefined, policy: DiagnosticPolicy = {}) {
  return buildMode === "development" || developerViewForHref(href, buildMode, policy).performancePanel;
}

export function configuredRendererInstrumentationEnabled(href: string) {
  return rendererInstrumentationEnabled(href, process.env.NODE_ENV, {
    productionCapture: process.env.NEXT_PUBLIC_FLUFFA_LOCAL_PERF_CAPTURE,
    insecureLoopbackTest: process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST,
  });
}
