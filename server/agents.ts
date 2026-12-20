import { GoogleGenAI } from '@google/genai';
import { recordGeminiHealth } from './external.ts';

export const GEMINI_MODEL = 'gemini-helium';
const MAX_JSON_CONTEXT_CHARS = 50_000;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    recordGeminiHealth(false, 'GEMINI_API_KEY is not configured in environment secrets.');
    const err = new Error('GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to run AI agent reasoning.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function classifyGeminiError(err: unknown): { statusCode: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; statusCode?: number })?.status ||
    (err as { statusCode?: number })?.statusCode;

  if (status === 403 || raw.includes('free tier is not available') || raw.includes('PERMISSION_DENIED')) {
    const msg = 'Gemini API rejected the request (403). Billing or API key permissions must be enabled for this project in Settings > Secrets.';
    recordGeminiHealth(false, msg);
    return { statusCode: 403, message: msg };
  }
  if (status === 429 || raw.includes('RESOURCE_EXHAUSTED')) {
    const msg = 'Gemini API rate limit or quota reached (429). Please retry shortly or verify billing tier.';
    recordGeminiHealth(false, msg);
    return { statusCode: 429, message: msg };
  }
  if (status === 400 && (raw.includes('API_KEY') || raw.includes('API key'))) {
    const msg = 'Gemini API key is invalid (400). Verify GEMINI_API_KEY in Settings > Secrets.';
    recordGeminiHealth(false, msg);
    return { statusCode: 400, message: msg };
  }
  return { statusCode: 502, message: raw };
}

function parseStrictJson<T = Record<string, unknown>>(rawText: string | undefined): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error('Model returned an empty response instead of structured JSON.');
  }
  const stripped = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsed = JSON.parse(stripped) as T;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Model returned non-object JSON payload.');
  }
  return parsed;
}

async function withTimeoutAndRetry<T>(
  fn: () => Promise<T>,
  timeoutMs = 25000,
  retries = 1
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Agent timed out after ${timeoutMs}ms`)), timeoutMs)
        ),
      ]);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status = (err as { status?: number })?.status;
      if (
        status === 400 ||
        status === 401 ||
        status === 403 ||
        msg.includes('API_KEY') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('free tier is not available') ||
        msg.includes('not configured')
      ) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

export interface AgentRunResult {
  agentName: string;
  status: 'completed' | 'failed' | 'skipped';
  durationMs: number;
  modelUsed: string;
  inputSource: string;
  outputSummary: string;
  structuredOutput?: unknown;
  errorMessage?: string;
}

export async function runPerceptionAgent(
  imageBase64: string,
  mimeType: string,
  locationLabel: string
): Promise<AgentRunResult> {
  const started = Date.now();
  try {
    const ai = getClient();
    const interaction = await withTimeoutAndRetry(() =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'You are the Traffic Perception Agent inside ROADGUARD AI. Inspect the supplied traffic frame and return structured scene observations ONLY from what is visibly present. Never identify people personally, never infer age or medical conditions, and mark all distance/speed estimates as uncalibrated.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: imageBase64,
          },
          {
            type: 'text',
            text: `Analyze this traffic scene from "${locationLabel}". Identify vehicles, pedestrians, cyclists, visible lane/surface conditions, and up to 10 normalized detections with approximate bounding boxes (x, y, width, height in 0-100 percentage of image dimensions). Describe any visible crossing or lane conflict indicators.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              vehicleCount: { type: 'integer' },
              pedestrianCount: { type: 'integer' },
              cyclistCount: { type: 'integer' },
              roadSurface: { type: 'string' },
              lightingCondition: { type: 'string' },
              sceneSummary: { type: 'string' },
              detections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    label: { type: 'string' },
                    category: { type: 'string', enum: ['vehicle', 'heavy_vehicle', 'pedestrian', 'cyclist'] },
                    confidence: { type: 'number' },
                    x: { type: 'number' },
                    y: { type: 'number' },
                    width: { type: 'number' },
                    height: { type: 'number' },
                    movementNote: { type: 'string' },
                  },
                  required: ['id', 'label', 'category', 'confidence', 'x', 'y', 'width', 'height', 'movementNote'],
                },
              },
              potentialConflicts: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['vehicleCount', 'pedestrianCount', 'cyclistCount', 'roadSurface', 'lightingCondition', 'sceneSummary', 'detections', 'potentialConflicts'],
          },
        },
      })
    );
    const parsed = parseStrictJson<{
      vehicleCount?: number;
      pedestrianCount?: number;
      sceneSummary?: string;
    }>(interaction.output_text);
    recordGeminiHealth(true, `Server-side Interactions API active (${GEMINI_MODEL}).`);
    return {
      agentName: 'Traffic Perception Agent',
      status: 'completed',
      durationMs: Date.now() - started,
      modelUsed: GEMINI_MODEL,
      inputSource: `Frame: ${locationLabel}`.slice(0, 160),
      outputSummary: parsed.sceneSummary || `Detected ${parsed.vehicleCount ?? 0} vehicles and ${parsed.pedestrianCount ?? 0} pedestrians.`,
      structuredOutput: {
        ...parsed,
        calibrated: false,
        note: 'Estimated from single-frame multimodal inspection. Use a calibrated YOLO/OpenCV sidecar for continuous high-FPS tracking.',
      },
    };
  } catch (err) {
    const classified = classifyGeminiError(err);
    return {
      agentName: 'Traffic Perception Agent',
      status: 'failed',
      durationMs: Date.now() - started,
      modelUsed: GEMINI_MODEL,
      inputSource: `Frame: ${locationLabel}`.slice(0, 160),
      outputSummary: 'Perception analysis failed.',
      errorMessage: classified.message,
    };
  }
}

export async function runCentralOrchestrator(params: {
  eventContext: string;
  locationLabel: string;
  requestedAgents: string[];
  quantitativeData: Record<string, unknown>;
}): Promise<{
  orchestrationId: string;
  overallRiskRating: string;
  unifiedSummary: string;
  recommendations: string[];
  agentRuns: AgentRunResult[];
}> {
  const serializedQty = JSON.stringify(params.quantitativeData || {});
  if (serializedQty.length > MAX_JSON_CONTEXT_CHARS) {
    const err = new Error('quantitativeData payload exceeds maximum allowed size.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const orchestrationId = `orch-${Date.now()}`;
  const ai = getClient();
  const agentRuns: AgentRunResult[] = [];

  const tasks: Array<{ name: string; instruction: string; schema: Record<string, unknown> }> = [
    {
      name: 'Behaviour Intelligence Agent',
      instruction:
        'Evaluate driving behaviour patterns from the provided evidence ONLY. Never identify drivers personally or claim driver intent. Return structured behaviour risk assessment.',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          primaryCategory: { type: 'string' },
          severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
          confidence: { type: 'number' },
          evidenceNotes: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'primaryCategory', 'severity', 'confidence', 'evidenceNotes'],
      },
    },
    {
      name: 'Collision Prediction Agent',
      instruction:
        'Interpret the mathematical TTC/CPA calculations provided in quantitativeData. Never claim collision certainty. Explain uncertainty, assumptions, and preventive measures.',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          riskClassification: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
          uncertaintyNote: { type: 'string' },
          preventiveActions: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'riskClassification', 'uncertaintyNote', 'preventiveActions'],
      },
    },
    {
      name: 'Road Risk Intelligence Agent',
      instruction:
        'Explain the dynamic road risk score and contributing factors strictly using quantitativeData. Distinguish missing data from zero risk. Recommend targeted corridor interventions.',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          topDrivers: { type: 'array', items: { type: 'string' } },
          interventions: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'topDrivers', 'interventions'],
      },
    },
    {
      name: 'Vulnerable Road User Agent',
      instruction:
        'Assess pedestrian and cyclist exposure strictly from observations. Do NOT infer age, medical condition, or identity. Provide evidence-based crossing safety recommendations.',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          exposureLevel: { type: 'string', enum: ['low', 'moderate', 'high', 'critical'] },
          crossingRecommendations: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'exposureLevel', 'crossingRecommendations'],
      },
    },
    {
      name: 'Emergency Coordination Agent',
      instruction:
        'Assess response readiness based on verified incident facts. Always remind that human authorization is strictly required before dispatching any emergency service.',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          recommendedPriority: { type: 'string', enum: ['routine', 'elevated', 'urgent', 'critical'] },
          humanAuthorizationRequired: { type: 'boolean' },
          nextSteps: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'recommendedPriority', 'humanAuthorizationRequired', 'nextSteps'],
      },
    },
    {
      name: 'Digital Twin Simulation Agent',
      instruction:
        'Recommend comparative digital twin simulation scenarios (e.g. signal timing, speed limit, protected crossing) and clearly distinguish simulated projections from observed outcomes.',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          proposedScenarios: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'proposedScenarios'],
      },
    },
  ];

  const selected = tasks.filter((t) =>
    params.requestedAgents.length === 0 || params.requestedAgents.includes(t.name)
  );
  if (selected.length === 0) {
    const err = new Error('No recognized specialist agent names matched requestedAgents.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const settled = await Promise.all(
    selected.map(async (task) => {
      const started = Date.now();
      try {
        const interaction = await withTimeoutAndRetry(() =>
          ai.interactions.create({
            model: GEMINI_MODEL,
            store: false,
            system_instruction: `${task.instruction} Ground every statement strictly in the provided JSON context.`,
            input: JSON.stringify({
              location: params.locationLabel,
              eventContext: params.eventContext,
              quantitativeData: params.quantitativeData,
            }),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: task.schema,
            },
          })
        );
        const parsed = parseStrictJson<{ summary?: string }>(interaction.output_text);
        recordGeminiHealth(true, `Server-side Interactions API active (${GEMINI_MODEL}).`);
        return {
          agentName: task.name,
          status: 'completed' as const,
          durationMs: Date.now() - started,
          modelUsed: GEMINI_MODEL,
          inputSource: params.locationLabel.slice(0, 160),
          outputSummary: parsed.summary || 'Completed structured assessment.',
          structuredOutput: parsed,
        };
      } catch (err) {
        const classified = classifyGeminiError(err);
        return {
          agentName: task.name,
          status: 'failed' as const,
          durationMs: Date.now() - started,
          modelUsed: GEMINI_MODEL,
          inputSource: params.locationLabel.slice(0, 160),
          outputSummary: 'Agent execution failed; other agents continued normally.',
          errorMessage: classified.message,
        };
      }
    })
  );

  agentRuns.push(...settled);

  // If every single specialist failed, propagate failure honestly instead of calling synthesis blindly
  const completedCount = settled.filter((r) => r.status === 'completed').length;
  if (completedCount === 0) {
    const firstErr = settled.find((r) => r.errorMessage)?.errorMessage || 'All specialist agents failed.';
    agentRuns.push({
      agentName: 'Central Orchestrator',
      status: 'skipped',
      durationMs: 0,
      modelUsed: GEMINI_MODEL,
      inputSource: `${selected.length} specialist agents`,
      outputSummary: 'Skipped synthesis because no specialist agent completed successfully.',
      errorMessage: firstErr,
    });
    return {
      orchestrationId,
      overallRiskRating: 'moderate',
      unifiedSummary: `Multi-agent orchestration could not complete: ${firstErr}`,
      recommendations: [],
      agentRuns,
    };
  }

  const synthStarted = Date.now();
  let unifiedSummary = 'Partial multi-agent synthesis completed.';
  let overallRiskRating = 'moderate';
  let recommendations: string[] = [];

  try {
    const synth = await withTimeoutAndRetry(() =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'You are the Central Multi-Agent Coordinator for ROADGUARD AI. Synthesize specialist agent outputs into one concise operational briefing, resolving conflicts conservatively (safety-first). Never fabricate metrics not present in the input.',
        input: JSON.stringify({
          location: params.locationLabel,
          quantitativeData: params.quantitativeData,
          agentOutputs: agentRuns.map((r) => ({
            agent: r.agentName,
            status: r.status,
            summary: r.outputSummary,
            output: r.structuredOutput,
          })),
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              overallRiskRating: { type: 'string', enum: ['low', 'moderate', 'high', 'critical'] },
              unifiedSummary: { type: 'string' },
              recommendations: { type: 'array', items: { type: 'string' } },
            },
            required: ['overallRiskRating', 'unifiedSummary', 'recommendations'],
          },
        },
      })
    );
    const parsed = parseStrictJson<{
      overallRiskRating?: string;
      unifiedSummary?: string;
      recommendations?: string[];
    }>(synth.output_text);
    overallRiskRating = parsed.overallRiskRating || 'moderate';
    unifiedSummary = parsed.unifiedSummary || unifiedSummary;
    recommendations = Array.isArray(parsed.recommendations) ? parsed.recommendations.slice(0, 6) : [];
    agentRuns.push({
      agentName: 'Central Orchestrator',
      status: 'completed',
      durationMs: Date.now() - synthStarted,
      modelUsed: GEMINI_MODEL,
      inputSource: `${selected.length} specialist agents`,
      outputSummary: unifiedSummary,
      structuredOutput: parsed,
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    agentRuns.push({
      agentName: 'Central Orchestrator',
      status: 'failed',
      durationMs: Date.now() - synthStarted,
      modelUsed: GEMINI_MODEL,
      inputSource: `${selected.length} specialist agents`,
      outputSummary: 'Synthesis step failed; inspect individual agent outputs.',
      errorMessage: classified.message,
    });
  }

  return { orchestrationId, overallRiskRating, unifiedSummary, recommendations, agentRuns };
}

export async function queryRoadSafetyData(question: string, contextSnapshot: Record<string, unknown>) {
  const serialized = JSON.stringify(contextSnapshot || {});
  if (serialized.length > MAX_JSON_CONTEXT_CHARS) {
    const err = new Error('contextSnapshot exceeds maximum allowed size.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }
  const ai = getClient();
  try {
    const interaction = await withTimeoutAndRetry(() =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'You are the ROADGUARD AI Analyst Assistant. Answer the user strictly using the provided JSON snapshot of application records. Never invent metrics, incidents, camera feeds, or weather conditions. If the snapshot lacks the requested data, state that clearly. Keep answers structured, concise, and operational.',
        input: JSON.stringify({
          question,
          applicationDataSnapshot: contextSnapshot,
        }),
      })
    );
    const answer = interaction.output_text?.trim();
    if (!answer) {
      throw new Error('Model returned an empty response.');
    }
    recordGeminiHealth(true, `Server-side Interactions API active (${GEMINI_MODEL}).`);
    return {
      answer,
      modelUsed: GEMINI_MODEL,
      generatedAt: new Date().toISOString(),
    };
  } catch (err) {
    const classified = classifyGeminiError(err);
    const wrapped = new Error(classified.message);
    (wrapped as Error & { statusCode?: number }).statusCode = classified.statusCode;
    throw wrapped;
  }
}
