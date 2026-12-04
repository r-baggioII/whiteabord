'use strict';
/* Biblioteca de íconos para diagramas de software e IA.
 * Todos se dibujan con trazos sobre una grilla de 24×24 (datos de ruta SVG).
 * Son íconos genéricos propios: no reproducen logotipos de marcas. */

const circ = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const dot = (x, y) => `M${x} ${y}h0.01`;
const poly = (n, r, cx = 12, cy = 12, rot = -90) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (rot + (360 / n) * i) * Math.PI / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
};
const cyl = (x, y, w, h, rings = 1) => {
  const ry = 2.6, rx = w / 2;
  let d = `M${x} ${y + ry}a${rx} ${ry} 0 1 0 ${w} 0a${rx} ${ry} 0 1 0 ${-w} 0`;
  d += `M${x} ${y + ry}v${h - 2 * ry}a${rx} ${ry} 0 0 0 ${w} 0v${-(h - 2 * ry)}`;
  for (let i = 1; i <= rings; i++) {
    const yy = y + ry + ((h - 2 * ry) * i) / (rings + 1);
    d += `M${x} ${yy}a${rx} ${ry} 0 0 0 ${w} 0`;
  }
  return d;
};
const DOC = 'M6 3h9l4 4v14H6zM15 3v4h4';
const CUBE = 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5';
const LAYERS = 'M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4';
const USER = `${circ(12, 8, 4)}M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5`;
const SHIELD = 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z';
const SPARK = (cx, cy, r) => `M${cx} ${cy - r}l${r * 0.28} ${r * 0.72} ${r * 0.72} ${r * 0.28}-${r * 0.72} ${r * 0.28}-${r * 0.28} ${r * 0.72}-${r * 0.28}-${r * 0.72}-${r * 0.72}-${r * 0.28} ${r * 0.72}-${r * 0.28}z`;

const ICON_LIBRARY = [
  {
    id: 'k8s', name: 'Kubernetes', color: '#ff326ce5',
    icons: [
      { id: 'k8s-cluster', label: 'Cluster', d: `${poly(7, 9.5)}${circ(12, 9, 1.6)}${circ(9, 14.2, 1.6)}${circ(15, 14.2, 1.6)}` },
      { id: 'k8s-node', label: 'Node', d: `M4 4h16v7H4zM4 13h16v7H4z${dot(7.5, 7.5)}${dot(7.5, 16.5)}M11 7.5h6M11 16.5h6` },
      { id: 'k8s-pod', label: 'Pod', d: CUBE },
      { id: 'k8s-deployment', label: 'Deployment', d: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4M9 9.5h6v5H9z' },
      { id: 'k8s-replicaset', label: 'ReplicaSet', d: LAYERS },
      { id: 'k8s-service', label: 'Service', d: `${circ(12, 6, 2.2)}${circ(5.5, 18, 2.2)}${circ(12, 18, 2.2)}${circ(18.5, 18, 2.2)}M12 8.2v7.6M10.6 7.7L6.7 16.1M13.4 7.7l3.9 8.4` },
      { id: 'k8s-ingress', label: 'Ingress', d: 'M2.5 12h11M10 8.5l3.5 3.5-3.5 3.5M15 4h5v16h-5' },
      { id: 'k8s-namespace', label: 'Namespace', d: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z' },
      { id: 'k8s-configmap', label: 'ConfigMap', d: `${DOC}M9 12h7M9 15.5h7M9 8.5h3` },
      { id: 'k8s-secret', label: 'Secret', d: `${DOC}M9.5 14h6v4.5h-6zM10.8 14v-1.6a1.7 1.7 0 0 1 3.4 0V14` },
      { id: 'k8s-pv', label: 'Volume', d: cyl(5, 3, 14, 18) },
      { id: 'k8s-job', label: 'Job / CronJob', d: `${circ(12, 12, 9)}M12 7v5l3.5 2` },
      { id: 'k8s-hpa', label: 'Autoscaler', d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M9 9h6v6H9z' },
      { id: 'k8s-controlplane', label: 'Control plane', d: `M3 4h18v12H3zM8 20h8M12 16v4${circ(12, 10, 2.5)}M12 6.5v1M12 12.5v1M8.5 10h1M14.5 10h1` },
    ],
  },
  {
    id: 'containers', name: 'Contenedores', color: '#ff1d91e6',
    icons: [
      { id: 'ct-container', label: 'Container', d: 'M3 7h18v11H3zM7 7v11M11 7v11M15 7v11M19 7v11M3 5h18' },
      { id: 'ct-image', label: 'Image', d: LAYERS },
      { id: 'ct-registry', label: 'Registry', d: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
      { id: 'ct-file', label: 'Dockerfile', d: `${DOC}M10.5 11l-2 2.5 2 2.5M13.5 11l2 2.5-2 2.5` },
      { id: 'ct-compose', label: 'Compose', d: 'M3 4h7v6H3zM14 4h7v6h-7zM8.5 15h7v6h-7zM6.5 10v2.5h11V10M12 12.5V15' },
      { id: 'ct-volume', label: 'Volume', d: cyl(5, 3, 14, 18, 2) },
      { id: 'ct-network', label: 'Network', d: `${circ(12, 5, 2.2)}${circ(5, 18, 2.2)}${circ(19, 18, 2.2)}M10.9 6.9L6.1 16.1M13.1 6.9l4.8 9.2M7.2 18h9.6` },
      { id: 'ct-host', label: 'Host / VM', d: 'M3 4h18v12H3zM8 20h8M12 16v4M7 8h4v4H7zM13 8h4v4h-4z' },
    ],
  },
  {
    id: 'ai', name: 'IA / ML', color: '#ff8e44ec',
    icons: [
      { id: 'ai-llm', label: 'LLM', d: `M4 4h16v12H10l-5 4v-4H4z${SPARK(12, 10, 3.6)}` },
      { id: 'ai-agent', label: 'Agent', d: `M5 8h14v11H5zM12 8V5${circ(12, 3.8, 1.2)}${dot(9, 12.5)}${dot(15, 12.5)}M9.5 16h5M2.5 12v3M21.5 12v3` },
      { id: 'ai-model', label: 'Model', d: 'M12 5a3 3 0 0 0-5.6 1.4A3 3 0 0 0 4 10a3 3 0 0 0 1 5.4A3 3 0 0 0 9 19.6 3 3 0 0 0 12 18M12 5a3 3 0 0 1 5.6 1.4A3 3 0 0 1 20 10a3 3 0 0 1-1 5.4 3 3 0 0 1-4 4.2A3 3 0 0 1 12 18M12 5v13M8 10.5c1.3 0 2.2.7 2.5 2M16 10.5c-1.3 0-2.2.7-2.5 2' },
      { id: 'ai-neural', label: 'Neural net', d: `${circ(4.5, 7, 1.8)}${circ(4.5, 17, 1.8)}${circ(12, 4.5, 1.8)}${circ(12, 12, 1.8)}${circ(12, 19.5, 1.8)}${circ(19.5, 12, 1.8)}M6.2 6.4l4-1.3M6.2 7.8l4 3.4M6.2 16.2l4-3.4M6.2 17.6l4 1.3M6 8.4l4.6 9.6M6 15.6l4.6-9.6M13.6 5.4l4.4 5.6M13.8 12h3.9M13.6 18.6l4.4-5.6` },
      { id: 'ai-embedding', label: 'Embeddings', d: 'M4 4v16h16M4 20l11-11M11 9h4v4M4 20l5-9.5M4 20l11.5-3.5' },
      { id: 'ai-vectordb', label: 'Vector DB', d: `${cyl(5, 3, 14, 18)}${dot(9, 11.5)}${dot(12, 13)}${dot(15, 11.5)}${dot(10.5, 16.5)}${dot(13.5, 17)}` },
      { id: 'ai-rag', label: 'RAG / Retrieval', d: `M5 3h8l4 4v5M13 3v4h4M5 3v18h6${circ(16, 16, 3.5)}M18.5 18.5L21 21` },
      { id: 'ai-prompt', label: 'Prompt', d: 'M3 5h18v14H3zM7 10l3 2.5L7 15M12.5 15H17' },
      { id: 'ai-gpu', label: 'GPU / Compute', d: 'M7 7h10v10H7zM10 10h4v4h-4zM9.5 3v4M14.5 3v4M9.5 17v4M14.5 17v4M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4' },
      { id: 'ai-training', label: 'Training', d: 'M4 4v16h16M7 16l4-5 3 3 5-7M15 7h4v4' },
      { id: 'ai-dataset', label: 'Dataset', d: 'M4 5h16v14H4zM4 9.7h16M4 14.3h16M9.5 5v14' },
      { id: 'ai-tool', label: 'Tool / Function', d: 'M14.5 4.2a4.5 4.5 0 0 0-5.3 6L3.5 16 8 20.5l5.8-5.7a4.5 4.5 0 0 0 6-5.3l-2.8 2.7-2.6-.6-.6-2.6z' },
      { id: 'ai-mcp-server', label: 'MCP Server', d: `M3 4h11v6H3zM3 13h11v6H3z${dot(6, 7)}${dot(6, 16)}M9 7h2.5M9 16h2.5M14 11.5h3M17 8.5h2.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H17zM21 10h1.5M21 13h1.5` },
      { id: 'ai-mcp-client', label: 'MCP Client', d: 'M3 6h11v8H3zM1.5 17.5h14L14 14M3 14l-1.5 3.5M14 11.5h3M17 8.5h2.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H17zM21 10h1.5M21 13h1.5' },
      { id: 'ai-sandbox', label: 'Sandbox', d: 'M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M9.5 9l-3 3 3 3M14.5 9l3 3-3 3M13 8l-2 8' },
      { id: 'ai-classifier-s1', label: 'System 1 classifier', d: `M2 3h13l-5 6v5.5l-3 1.5V9z${circ(17.5, 16.5, 5)}M16 15l2-1.6V20` },
      { id: 'ai-classifier-s2', label: 'System 2 classifier', d: `M2 3h13l-5 6v5.5l-3 1.5V9z${circ(17.5, 16.5, 5)}M15.4 15.2a2.1 2.1 0 0 1 4.2 0c0 1.3-1.3 2.1-4.2 4.8h4.3` },
      { id: 'ai-apikey', label: 'API key', d: `${circ(6.5, 14, 3.5)}M10 14h11M18 14v3M15 14v2.5${SPARK(18, 6.5, 3)}` },
      { id: 'ai-guardrails', label: 'Guardrails', d: `${SHIELD}M8.5 12l2.5 2.5 4.5-5` },
      { id: 'ai-eval', label: 'Evaluation', d: 'M4 5h16v14H4zM7.5 15v-3M11 15V9M14.5 15v-4.5M18 15V8' },
      { id: 'ai-memory', label: 'Memory', d: `M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 7v10c0 1.7 3.6 3 8 3M20 7v3${circ(17, 17, 3.2)}M17 15.3V17l1.2 1` },
      { id: 'ai-skill', label: 'Agent skill', d: `M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z${SPARK(12, 13.5, 4.2)}` },
      { id: 'ai-sparkle', label: 'AI', d: `${SPARK(10, 13, 7)}${SPARK(18.5, 5.5, 2.8)}` },
    ],
  },
  {
    id: 'security', name: 'Seguridad y autenticación', color: '#ffe0761b',
    icons: [
      { id: 'sec-user', label: 'User', d: USER },
      { id: 'sec-users', label: 'Group / Role', d: `${circ(9, 8, 3.5)}M2.5 20c0-3.6 2.9-5.6 6.5-5.6s6.5 2 6.5 5.6M15.5 4.6a3.5 3.5 0 0 1 0 6.8M18 14.6c2.1.6 3.5 2.4 3.5 5.4` },
      { id: 'sec-login', label: 'Authentication', d: 'M14 3h5v18h-5M9 16.5l4.5-4.5L9 7.5M13.5 12H3' },
      { id: 'sec-authz', label: 'Authorization', d: 'M6 3h12v18H6zM9 8l1.2 1.2L12.5 7M14 8.2h1.5M9 13l1.2 1.2 2.3-2.2M14 13.2h1.5M9 17.5h6.5' },
      { id: 'sec-lock', label: 'Lock', d: 'M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11M12 15v2.5' },
      { id: 'sec-unlock', label: 'Unlocked', d: 'M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 7.6-1.7M12 15v2.5' },
      { id: 'sec-key', label: 'API key', d: `${circ(7.5, 16.5, 4)}M10.4 13.6L20 4M16.5 7.5l2.5 2.5M14 10l2 2` },
      { id: 'sec-token', label: 'Token / JWT', d: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM15 7v10M7 10.5h4.5M7 13.5h3' },
      { id: 'sec-shield', label: 'Security', d: `${SHIELD}M8.5 12l2.5 2.5 4.5-5` },
      { id: 'sec-idp', label: 'Identity provider', d: `M3 5h18v14H3z${circ(8.5, 10.5, 2)}M5.5 16c.5-1.6 1.6-2.3 3-2.3s2.5.7 3 2.3M14 9.5h4.5M14 13h4.5` },
      { id: 'sec-sso', label: 'OAuth / SSO', d: `${circ(12, 12, 3)}M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2` },
      { id: 'sec-mfa', label: 'MFA', d: 'M7 3h10v18H7zM11 18h2M9.5 11l2 2 3-3.5' },
      { id: 'sec-firewall', label: 'Firewall', d: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19' },
      { id: 'sec-cert', label: 'Certificate / TLS', d: `M4 4h16v11H4z${circ(15.5, 15, 2.6)}M13.8 17l-1 4 2.7-1.4 2.7 1.4-1-4M7 8h7M7 11h4` },
    ],
  },
  {
    id: 'cloud', name: 'Nube e infraestructura', color: '#ff0f9d8a',
    icons: [
      { id: 'cl-cloud', label: 'Cloud', d: 'M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 10a4.3 4.3 0 0 1-.5 8.5z' },
      { id: 'cl-server', label: 'Server', d: `M4 3h16v8H4zM4 13h16v8H4z${dot(7.5, 7)}${dot(7.5, 17)}M11 7h6M11 17h6` },
      { id: 'cl-database', label: 'Database', d: cyl(5, 3, 14, 18, 2) },
      { id: 'cl-storage', label: 'Object storage', d: 'M4 6c0 1.1 3.6 2 8 2s8-.9 8-2-3.6-2-8-2-8 .9-8 2zM4 6l1.8 13c.2 1.1 2.8 2 6.2 2s6-.9 6.2-2L20 6' },
      { id: 'cl-lb', label: 'Load balancer', d: `${circ(5, 12, 2.2)}M7.2 12H11M11 12l4-6h4M11 12h8M11 12l4 6h4M17 4l2 2-2 2M17 10l2 2-2 2M17 16l2 2-2 2` },
      { id: 'cl-gateway', label: 'API gateway', d: 'M2.5 12h5M16.5 12h5M7.5 6h9v12h-9zM11 9.5L9 12l2 2.5M13 9.5l2 2.5-2 2.5' },
      { id: 'cl-cdn', label: 'CDN / Internet', d: `${circ(12, 12, 9)}M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z` },
      { id: 'cl-function', label: 'Serverless function', d: 'M16.5 4.3C13.3 3.4 11.5 4.5 11 7.5L8.5 19.5c-.5 1.5-1.5 1.8-3 1.4M7.5 10.5h7.5' },
      { id: 'cl-queue', label: 'Queue / Broker', d: 'M3 7h18v10H3zM7.5 7v10M12 7v10M16.5 7v10' },
      { id: 'cl-stream', label: 'Event stream', d: 'M3 8c3 0 3-3 6-3s3 3 6 3 3-3 6-3M3 14c3 0 3-3 6-3s3 3 6 3 3-3 6-3M3 20c3 0 3-3 6-3s3 3 6 3 3-3 6-3' },
      { id: 'cl-cache', label: 'Cache', d: 'M13 3L5 14h6l-1 7 8-11h-6z' },
      { id: 'cl-monitoring', label: 'Monitoring', d: 'M3 12h4l2.5-6 4.5 12 2.5-6H21' },
      { id: 'cl-logs', label: 'Logs', d: `${DOC}M9 11h7M9 14h7M9 17h5` },
      { id: 'cl-region', label: 'Region / Zone', d: `M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z${circ(12, 9.5, 2.5)}` },
    ],
  },
  {
    id: 'github', name: 'GitHub', color: '#ff24292f',
    icons: [
      { id: 'gh-repo', label: 'Repository', d: 'M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0-2 2zM5 19a2 2 0 0 0 2 2h2M15 21h4v-4M9.5 17v5l1.75-1.2L13 22v-5M9 7.5h6' },
      { id: 'gh-pr', label: 'Pull request', d: `${circ(6, 5, 2)}${circ(6, 19, 2)}${circ(18, 19, 2)}M6 7v10M18 17V9a3 3 0 0 0-3-3h-4M13.5 3.5L11 6l2.5 2.5` },
      { id: 'gh-merge', label: 'Merge', d: `${circ(6, 5, 2)}${circ(6, 19, 2)}${circ(18, 12, 2)}M6 7v10M6 7a5 5 0 0 0 5 5h5` },
      { id: 'gh-branch', label: 'Branch', d: `${circ(6, 5, 2)}${circ(6, 19, 2)}${circ(18, 7, 2)}M6 7v10M18 9c0 5-12 3-12 8` },
      { id: 'gh-commit', label: 'Commit', d: `${circ(12, 12, 3.5)}M2 12h6.5M15.5 12H22` },
      { id: 'gh-fork', label: 'Fork', d: `${circ(6, 5, 2)}${circ(18, 5, 2)}${circ(12, 19, 2)}M6 7v2a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7M12 12v5` },
      { id: 'gh-issue', label: 'Issue', d: `${circ(12, 12, 9)}${circ(12, 12, 1.6)}` },
      { id: 'gh-actions', label: 'Actions / Workflow', d: `${circ(12, 12, 9)}M10 8.5v7l5.5-3.5z` },
      { id: 'gh-release', label: 'Release / Tag', d: `M3 3h8l10 10-8 8L3 11z${circ(7.5, 7.5, 1.5)}` },
      { id: 'gh-org', label: 'Organization', d: 'M4 21V5l8-2v18M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2' },
    ],
  },
  {
    id: 'dev', name: 'Desarrollo de software', color: '#ff4a5368',
    icons: [
      { id: 'dev-developer', label: 'Developer', d: `${circ(12, 5.5, 3)}M6.5 13c.8-2.2 3-3.4 5.5-3.4s4.7 1.2 5.5 3.4M4 13h16v6H4zM2 21h20M10.5 14.5L9 16l1.5 1.5M13.5 14.5L15 16l-1.5 1.5` },
      { id: 'dev-api', label: 'API', d: 'M8 4c-2 0-3 1-3 3v2c0 1.5-.8 2.5-2 3 1.2.5 2 1.5 2 3v2c0 2 1 3 3 3M16 4c2 0 3 1 3 3v2c0 1.5.8 2.5 2 3-1.2.5-2 1.5-2 3v2c0 2-1 3-3 3' },
      { id: 'dev-code', label: 'Code', d: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16' },
      { id: 'dev-terminal', label: 'Terminal / CLI', d: 'M3 5h18v14H3zM7 9.5l3 2.5-3 2.5M12.5 15H17' },
      { id: 'dev-web', label: 'Web app', d: `M3 5h18v14H3zM3 9h18${dot(6, 7)}${dot(8.5, 7)}${dot(11, 7)}` },
      { id: 'dev-mobile', label: 'Mobile app', d: 'M7 3h10v18H7zM11 18h2' },
      { id: 'dev-microservice', label: 'Microservice', d: `${poly(6, 9, 12, 12, -90)}${poly(6, 4, 12, 12, -90)}` },
      { id: 'dev-git', label: 'Git / Branch', d: `${circ(6, 5, 2)}${circ(6, 19, 2)}${circ(18, 7, 2)}M6 7v10M18 9c0 5-12 3-12 8` },
      { id: 'dev-cicd', label: 'CI/CD', d: 'M7 8a4 4 0 1 0 0 8c2.5 0 3.5-2 5-4s2.5-4 5-4a4 4 0 1 1 0 8c-2.5 0-3.5-2-5-4S9.5 8 7 8z' },
      { id: 'dev-package', label: 'Package', d: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M7.5 5l9 4' },
      { id: 'dev-event', label: 'Event / Webhook', d: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20.5a2 2 0 0 0 4 0' },
      { id: 'dev-config', label: 'Settings', d: `${circ(12, 12, 3)}${circ(12, 12, 6.5)}M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1` },
      { id: 'dev-bug', label: 'Bug', d: 'M8 9h8v6a4 4 0 0 1-8 0zM9.5 9V7.5a2.5 2.5 0 0 1 5 0V9M12 11v8M3.5 13H8M16 13h4.5M4.5 8.5L8 10M20 8.5L16 10M4.5 18.5L8 16.5M19.5 18.5L16 16.5' },
      { id: 'dev-test', label: 'Tests', d: 'M9 3h6M10 3v6l-5 9.5A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9' },
      { id: 'dev-doc', label: 'Docs', d: 'M4 5c3-1.5 5.5-1.5 8 0 2.5-1.5 5-1.5 8 0v14c-3-1.5-5.5-1.5-8 0-2.5-1.5-5-1.5-8 0zM12 5v14' },
    ],
  },
];

const ICON_INDEX = new Map();
for (const cat of ICON_LIBRARY) {
  for (const ic of cat.icons) ICON_INDEX.set(ic.id, { ...ic, color: cat.color, category: cat.name });
}

const _iconPaths = new Map();
function iconPath2D(id) {
  let p = _iconPaths.get(id);
  if (!p) {
    const def = ICON_INDEX.get(id);
    p = new Path2D(def ? def.d : `${circ(12, 12, 8)}M10 9.5a2 2 0 1 1 2.5 2c-.4.2-.5.5-.5 1V14M12 16.5h.01`);
    _iconPaths.set(id, p);
  }
  return p;
}

/* Tono claro del color de una categoría, para el fondo de la tarjeta del ícono. */
function iconTint(argb) {
  return '#1f' + argb.slice(3);
}
