import { z } from 'zod';

export const idSchema = z.string().min(1).max(120).regex(/^[\p{L}\p{N}_.:-]+$/u);
export const labelSchema = z.string().trim().min(1).max(120);
export const safePath = (p: string) => p.length > 0 && p.length <= 500 &&
  !p.startsWith('/') && !p.includes('\\') && !p.includes('\0') &&
  !/^[a-z]:/i.test(p) && p.split('/').every(s => s !== '' && s !== '.' && s !== '..');
export const pathSchema = z.string().refine(safePath, '허용되지 않는 상대 경로입니다.');
export const sourceSchema = z.enum(['user', 'automated', 'manual', 'synthetic']);
export type RecordSource = z.infer<typeof sourceSchema>;
export const sourceNames: Record<RecordSource, string> = {
  user: '실제 이용', automated: '자동 시험', manual: '수동 재현', synthetic: '가상 자료',
};
export const fileSchema = z.object({
  path: pathSchema, bytes: z.number().int().nonnegative().max(30 * 1024 * 1024),
  hash: z.string().min(1).max(100), text: z.string().max(2 * 1024 * 1024).optional(),
});
export type SourceFile = z.infer<typeof fileSchema>;
export const inventorySchema=z.object({total:z.number().int().nonnegative(),
  excluded:z.array(z.object({path:pathSchema,reason:z.string().max(120)})).max(10000)});
export type ImportInventory=z.infer<typeof inventorySchema>;
export const versionSchema = z.object({
  id: idSchema, label: labelSchema, createdAt: z.string().max(40), origin: z.string().max(300),
  files: z.array(fileSchema).max(2500).refine(a => new Set(a.map(f => f.path)).size === a.length, '중복 파일 경로입니다.'),
  inventory:inventorySchema.optional(),
});
export type Version = z.infer<typeof versionSchema>;
export const actionSchema = z.enum(['goto', 'click', 'fill', 'select', 'text', 'visible', 'url', 'wait', 'snapshot', 'changed', 'same', 'enabled']);
export type Action = z.infer<typeof actionSchema>;
export const stepSchema = z.object({
  id: idSchema, action: actionSchema, target: z.string().max(500), value: z.string().max(2000),
  timeoutMs: z.number().int().min(100).max(10000),
  label: z.string().trim().min(1).max(120).optional(),
});
export type Step = z.infer<typeof stepSchema>;
export const viewportSchema = z.object({width: z.number().int().min(320).max(3840), height: z.number().int().min(320).max(2160)});
export const scenarioSchema = z.object({
  id: idSchema, name: labelSchema, steps: z.array(stepSchema).min(1).max(100), viewport: viewportSchema,
  expectation: z.string().trim().min(1).max(300).optional(),
  introducedIn: idSchema.optional(),
});
export type Scenario = z.infer<typeof scenarioSchema>;
export const incidentSchema = z.object({
  type: z.enum(['exception', 'console', 'request', 'layout']), message: z.string().max(1000),
  file: z.string().max(500), line: z.number().int().nonnegative(),
});
export type Incident = z.infer<typeof incidentSchema>;
export const stepResultSchema = z.object({
  id: idSchema, status: z.enum(['pass', 'fail', 'unrun']), durationMs: z.number().nonnegative(), message: z.string().max(1000),
});
export const elementSchema = z.object({
  key:z.string().min(1).max(250), x:z.number().min(-100000).max(100000), y:z.number().min(-100000).max(100000),
  width:z.number().nonnegative().max(100000), height:z.number().nonnegative().max(100000),
});
export type UiElement = z.infer<typeof elementSchema>;
export const caseResultSchema = z.object({
  id: idSchema, name: labelSchema, signature: z.string().max(100), status: z.enum(['pass', 'fail', 'blocked']),
  durationMs: z.number().nonnegative(), steps: z.array(stepResultSchema).max(100),
  incidents: z.array(incidentSchema).max(200), elements:z.array(elementSchema).max(150).optional(),
  screenshot: z.string().max(7_000_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).optional(),
});
export type CaseResult = z.infer<typeof caseResultSchema>;
export const runResultSchema = z.object({
  schema: z.literal(1), kind: z.literal('patchscope-run'), versionId: idSchema, createdAt: z.string().max(40),
  environment: z.string().max(300), durationMs: z.number().nonnegative(), cases: z.array(caseResultSchema).max(2000),
});
export type RunResult = z.infer<typeof runResultSchema>;
export const eventSchema = z.object({
  id: idSchema, project: labelSchema, version: idSchema, session: idSchema, feature: idSchema,
  stage: idSchema.optional(), event: z.enum(['session_start', 'stage_start', 'action', 'invalid_action', 'retry', 'session_end', 'error']),
  elapsedMs: z.number().nonnegative().max(7 * 86400000), at: z.string().max(40),
  source: sourceSchema, reason: idSchema.optional(), outcome: z.enum(['completed', 'abandoned']).optional(),
  level: idSchema.optional(), legacy: z.boolean().optional(),
});
export type TraceEvent = z.infer<typeof eventSchema>;
export const traceSchema = z.object({schema: z.literal(1), kind: z.literal('patchscope-events'), events: z.array(eventSchema).max(100000)});
const imageData = z.string().max(12_000_000).regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/);
export const conditionCategories = ['existing','added','screen','custom'] as const;
export const repairOptions = ['design','existing','added','data','unrelated','libraries','plan','retest','explain'] as const;
export const repairPlanSchema = z.object({
  scope:z.enum(['focused','related','custom']).default('focused'),
  issueKeys:z.array(z.string().max(500)).max(200).default([]),
  options:z.array(z.enum(repairOptions)).default([...repairOptions]),
  checks:z.array(z.object({id:idSchema,label:labelSchema,category:z.enum(conditionCategories),
    scenarioId:idSchema.optional(),selected:z.boolean()})).max(300).default([]),
  allowedFiles:z.array(pathSchema).max(2500).default([]),
  protectedFiles:z.array(pathSchema).max(2500).default([]),
  notes:z.string().max(2000).default(''),
});
export type RepairPlan = z.infer<typeof repairPlanSchema>;
export const featureCategories=['existing','changed','affected','added','removed','moved','review'] as const;
export const featureCategorySchema=z.enum(featureCategories);
export type FeatureCategory=z.infer<typeof featureCategorySchema>;
export const featureReviewSchema=z.object({
  id:idSchema,name:labelSchema,description:z.string().max(500).default(''),
  category:featureCategorySchema,role:z.enum(['none','keep','fix','both']).default('none'),
  confirmed:z.boolean().default(false),excluded:z.boolean().default(false),manual:z.boolean().default(false),nameEdited:z.boolean().optional()
});
export type FeatureReview=z.infer<typeof featureReviewSchema>;
export const featureCheckSchema=z.object({
  id:idSchema,pair:z.string().max(250),featureId:idSchema,versionId:idSchema,
  result:z.enum(['pass','fail','unknown','absent','unsupported']),note:z.string().max(1000),at:z.string().max(40)
});
export type FeatureCheck=z.infer<typeof featureCheckSchema>;
export const pairKey=(before:string,after:string)=>before+'|'+after;
export const visualSchema = z.object({
  id: idSchema, name: labelSchema, before: imageData, after: imageData,
  decision: z.enum(['pending', 'approved', 'review']), createdAt: z.string().max(40),
  elementsBefore:z.array(elementSchema).max(150).optional(),elementsAfter:z.array(elementSchema).max(150).optional(),
});
export type VisualPair = z.infer<typeof visualSchema>;
export const bundleSchema = z.object({
  schema: z.literal(1), project: z.object({id: idSchema, name: labelSchema, createdAt: z.string().max(40), updatedAt: z.string().max(40),
    exampleId:z.enum(['onbit','tasks','calculator']).optional(),
    exampleRevision:z.string().max(80).optional(), exampleBaseline:z.string().max(100).optional()}),
  reviewSelection:z.object({normal:idSchema,fault:idSchema,fixed:idSchema}).optional(),
  comparisonSelection:z.object({before:idSchema,after:idSchema}).optional(),
  versions: z.array(versionSchema).max(30), scenarios: z.array(scenarioSchema).max(200),
  runs: z.array(runResultSchema).max(100), events: z.array(eventSchema).max(100000), visuals: z.array(visualSchema).max(50),
    requestHistory: z.array(z.object({id:idSchema, before:idSchema, after:idSchema, title:labelSchema,
      text:z.string().max(100000), createdAt:z.string().max(40)})).max(50).default([]),
    issues: z.record(z.string(), z.object({status:z.enum(['open','review','fixed']), note:z.string().max(1000)})).default({}),
  aiReviews: z.record(z.string().max(500), z.object({hypothesis:z.string().trim().min(1).max(1000),
    test:z.string().trim().min(1).max(1000), at:z.string().max(40)})).default({}),
  measurements: z.array(z.object({id:idSchema, method:z.enum(['manual','automated']), seconds:z.number().positive().max(86400),
    actions:z.number().int().nonnegative().max(10000), scope:labelSchema, at:z.string().max(40)})).max(500).default([]),
    manualIssues:z.array(z.object({id:idSchema,before:idSchema,after:idSchema,feature:labelSchema,
      expected:z.string().trim().min(1).max(500),actual:z.string().trim().min(1).max(500),
    steps:z.array(z.string().trim().min(1).max(200)).max(20),at:z.string().max(40),
    part:z.string().max(120).optional(),afterWork:z.string().max(500).optional(),
    errorMessage:z.string().max(1000).optional(),featureId:idSchema.optional(),
    unchanged:z.string().max(500).optional(),screenshot:imageData.optional()})).max(100).default([]),
  repairPlan:repairPlanSchema.optional(),
  repairPlans:z.record(z.string().max(250),repairPlanSchema).default({}),
  featureReviews:z.record(z.string().max(250),z.array(featureReviewSchema).max(500)).default({}),
  featureChecks:z.array(featureCheckSchema).max(3000).default([]),
    observations:z.array(z.object({id:idSchema,versionId:idSchema,scenarioId:idSchema,
    result:z.enum(['pass','fail','unknown']),note:z.string().max(1000),at:z.string().max(40)})).max(1000).default([]),
});
export type Bundle = z.infer<typeof bundleSchema>;

export const uid = () => globalThis.crypto.randomUUID();
export const now = () => new Date().toISOString();
export function scenarioSignature(s: Scenario): string {
  const value = JSON.stringify([s.viewport, s.steps.map(({action, target, value, timeoutMs}) => [action, target, value, timeoutMs])]);
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}
export function newBundle(name: string): Bundle {
  const date = now();
  return {schema: 1, project: {id: uid(), name: labelSchema.parse(name), createdAt: date, updatedAt: date},
    versions: [], scenarios: [], runs: [], events: [], visuals: [], issues: {}, aiReviews: {}, measurements: [],observations:[],manualIssues:[],
    repairPlans:{},featureReviews:{},featureChecks:[],requestHistory:[]};
}
