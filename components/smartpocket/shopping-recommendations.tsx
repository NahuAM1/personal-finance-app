'use client';

import { useState, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Sparkles, Loader2, ShoppingCart, Copy, Check, Lightbulb, Info } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { AiRouteError, toastAiNotice, toastAiProblem } from '@/components/ai-settings/ai-toasts';
import { routeProblemOf } from '@/lib/ai/settings/connect-ai';

type Confidence = 'high' | 'medium' | 'low';

type BadgeVariant = NonNullable<BadgeProps['variant']>;

interface Recommendation {
  product_name: string;
  suggested_quantity: number;
  estimated_price: number;
  frequency: string;
  reason: string;
  confidence?: Confidence;
  urgency?: 'overdue' | 'due_soon' | 'scheduled' | 'experimental';
  days_until_expected?: number | null;
  category: string;
}

interface RecommendationsResponse {
  recommendations: Recommendation[];
  insights: string;
  data_note?: string;
  message?: string;
  total_estimated?: number;
  /** Why their own AI did not write the reasons, when it could not. */
  notice?: string;
}

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: 'Alta',
  medium: 'Media',
  low: 'Baja',
};

const CONFIDENCE_VARIANTS: Record<Confidence, BadgeVariant> = {
  high: 'success',
  medium: 'warning',
  low: 'secondary',
};

const URGENCY_LABELS: Record<NonNullable<Recommendation['urgency']>, string> = {
  overdue: 'Vencido',
  due_soon: 'Pronto',
  scheduled: 'Programado',
  experimental: 'Experimental',
};

const URGENCY_VARIANTS: Record<NonNullable<Recommendation['urgency']>, BadgeVariant> = {
  overdue: 'destructive',
  due_soon: 'warning',
  scheduled: 'outline',
  experimental: 'secondary',
};

function formatDaysUntil(days: number | null | undefined): string | null {
  if (days === null || days === undefined) return null;
  if (days < 0) return `${Math.abs(days)}d atrasado`;
  if (days === 0) return 'hoy';
  return `en ${days}d`;
}

export function ShoppingRecommendations() {
  const [data, setData] = useState<RecommendationsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const generateRecommendations = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/smartpocket/shopping-recommendations', {
        method: 'POST',
      });

      if (!response.ok) {
        // `code`: a refusal that their own AI gets past (lib/ai/features/replies.ts).
        const problem = await routeProblemOf(response);
        throw new AiRouteError(problem.message ?? 'Error al generar recomendaciones', problem.code);
      }

      const result: RecommendationsResponse = await response.json();
      setData(result);

      if (result.message) {
        toast({
          title: 'Información',
          description: result.message,
          variant: 'info',
        });
      }
      // Why their own AI did not write the reasons, when it could not.
      if (result.notice) toastAiNotice(result.notice);
    } catch (error) {
      toastAiProblem(
        'Error',
        error instanceof Error ? error.message : 'No se pudieron generar recomendaciones',
        error instanceof AiRouteError ? error.code : null,
      );
    } finally {
      setLoading(false);
    }
  };

  const estimatedTotal = useMemo(
    () => data?.recommendations?.reduce(
      (sum, r) => sum + r.estimated_price * r.suggested_quantity,
      0
    ) || 0,
    [data?.recommendations]
  );

  const groupedByCategory = useMemo(() => {
    const groups: Map<string, Recommendation[]> = new Map();
    if (!data?.recommendations) return groups;

    for (const rec of data.recommendations) {
      const category: string = rec.category;
      const existing: Recommendation[] | undefined = groups.get(category);
      if (existing !== undefined) {
        existing.push(rec);
      } else {
        groups.set(category, [rec]);
      }
    }
    return groups;
  }, [data?.recommendations]);

  const copyList = () => {
    if (!data?.recommendations) return;

    const lines: string[] = [];
    groupedByCategory.forEach((recs, category) => {
      lines.push(category);
      recs.forEach((r) => {
        lines.push(`- ${r.product_name} x${r.suggested_quantity}`);
      });
      lines.push('');
    });

    const text = lines.join('\n').trimEnd();

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);

    toast({
      title: 'Copiado',
      description: 'Lista de compras copiada al portapapeles',
    });
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
              Lista de Compras IA
            </CardTitle>
            <CardDescription>
              Genera una lista de compras inteligente basada en tu historial
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            {data?.recommendations && data.recommendations.length > 0 && (
              <Button
                variant="outline"
                onClick={copyList}
                aria-label="Copiar lista de compras"
              >
                {copied ? (
                  <Check className="h-4 w-4 mr-1 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4 mr-1" aria-hidden="true" />
                )}
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
            )}
            <Button
              onClick={generateRecommendations}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Generando...
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4 mr-2" />
                  Generar lista
                </>
              )}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {!data ? (
          <div className="flex flex-col items-center py-8 text-center text-sm text-muted-foreground">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
              <ShoppingCart className="h-7 w-7" aria-hidden="true" />
            </div>
            <p className="max-w-sm">Presiona &ldquo;Generar lista&rdquo; para crear tu lista de compras inteligente</p>
          </div>
        ) : data.recommendations?.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            <p>{data.message || 'No hay suficientes datos para generar recomendaciones.'}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Data note */}
            {data.data_note && (
              <div className="flex gap-2 rounded-md bg-muted p-3 text-label text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-info" aria-hidden="true" />
                <p>{data.data_note}</p>
              </div>
            )}

            {/* Insights */}
            {data.insights && (
              <div className="flex gap-3 rounded-md bg-brand-soft p-4">
                <Lightbulb className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" aria-hidden="true" />
                <p className="text-sm text-foreground">
                  {data.insights}
                </p>
              </div>
            )}

            {/* Recommended products, grouped by category */}
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              {Array.from(groupedByCategory.entries()).map(([category, recs], groupIndex) => (
                <div key={category} className="min-w-0 space-y-2">
                  <div className={`flex items-center gap-3 ${groupIndex === 0 ? '' : 'pt-2 lg:pt-0'}`}>
                    <div className="h-px flex-1 bg-border"></div>
                    <h3 className="rounded-full bg-muted px-3 py-1 text-label text-muted-foreground">
                      {category}
                    </h3>
                    <div className="h-px flex-1 bg-border"></div>
                  </div>
                  <div className="divide-y rounded-md border">
                    {recs.map((rec, index) => {
                      const confidence: Confidence = rec.confidence ?? 'low';
                      const urgency: Recommendation['urgency'] = rec.urgency;
                      const daysLabel: string | null = formatDaysUntil(rec.days_until_expected);

                      return (
                        <div
                          key={`${category}-${index}`}
                          className="flex min-h-14 items-start gap-3 px-4 py-3"
                        >
                          <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-soft text-label text-primary tabular-nums">
                            {index + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-title-sm text-foreground">
                              {rec.product_name}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="text-label text-muted-foreground tabular-nums">x{rec.suggested_quantity}</span>
                              <Badge variant="default" className="px-1.5 py-0">
                                {rec.frequency}
                              </Badge>
                              <Badge
                                variant={CONFIDENCE_VARIANTS[confidence]}
                                className="px-1.5 py-0"
                              >
                                Confianza: {CONFIDENCE_LABELS[confidence]}
                              </Badge>
                              {urgency !== undefined && (
                                <Badge
                                  variant={URGENCY_VARIANTS[urgency]}
                                  className="px-1.5 py-0"
                                >
                                  {URGENCY_LABELS[urgency]}
                                  {daysLabel !== null && ` (${daysLabel})`}
                                </Badge>
                              )}
                            </div>
                            <p className="mt-1.5 text-label text-muted-foreground">
                              {rec.reason}
                            </p>
                          </div>
                          <span className="flex-shrink-0 text-title-sm text-foreground tabular-nums">
                            ~${rec.estimated_price.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Estimated total */}
            <div className="flex items-center justify-between gap-3 rounded-md bg-brand-soft p-4">
              <span className="text-title text-foreground">
                Total estimado
              </span>
              <span className="text-headline text-primary tabular-nums">
                ~${estimatedTotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
