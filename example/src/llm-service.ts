/**
 * Real LLM Service using OpenAI API
 *
 * This replaces the mock LLM with actual OpenAI API calls for:
 * 1. Keyword generation from product titles/categories
 * 2. Relevance scoring between products
 */

import OpenAI from 'openai';
import type { Product } from './data.js';

// Lazy-initialized OpenAI client (initialized after dotenv loads in index.ts)
let openai: OpenAI | null = null;

function getOpenAIClient(): OpenAI {
  if (!openai) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY environment variable is not set');
    }
    openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });
  }
  return openai;
}

/**
 * LLM Service for competitor selection pipeline
 */
export const llmService = {
  /**
   * Generate search keywords from a product using GPT
   * This is the first LLM step in the pipeline
   */
  async generateKeywords(product: Product): Promise<string[]> {
    const prompt = `You are a product search expert. Given a product, extract the most relevant search keywords that would help find similar competitor products.

Product Title: ${product.title}
Category: ${product.category}
Brand: ${product.brand}
Attributes: ${JSON.stringify(product.attributes)}

Return ONLY a JSON array of 5-10 keywords, no explanation. Focus on:
- Product type (e.g., "laptop stand", "phone case")
- Key materials (e.g., "aluminum", "bamboo")
- Key features (e.g., "adjustable", "portable", "ergonomic")
- Category terms

Example output: ["laptop stand", "aluminum", "adjustable", "ergonomic", "computer accessory"]`;

    try {
      const response = await getOpenAIClient().chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are a product search keyword extraction assistant. Always respond with valid JSON arrays only.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.3, // Lower temperature for more consistent results
        max_tokens: 200,
      });

      const content = response.choices[0]?.message?.content?.trim() || '[]';

      // Parse the JSON array from the response
      try {
        // Handle potential markdown code blocks
        const cleanContent = content.replace(/```json\n?|\n?```/g, '').trim();
        const keywords = JSON.parse(cleanContent);
        if (Array.isArray(keywords)) {
          return keywords.map(k => String(k).toLowerCase());
        }
      } catch {
        // If parsing fails, extract words from the response
        console.warn('[LLM] Failed to parse keywords JSON, extracting manually');
        const words = content.match(/["']([^"']+)["']/g);
        if (words) {
          return words.map((w: string) => w.replace(/["']/g, '').toLowerCase());
        }
      }

      return [];
    } catch (error) {
      console.error('[LLM] Error generating keywords:', error);
      throw error;
    }
  },

  /**
   * Score the relevance of candidate products to a source product using GPT
   * This is the main LLM step for determining which competitors are actually relevant
   */
  async scoreRelevance(
    source: Product,
    candidates: Product[]
  ): Promise<Array<Product & { relevanceScore: number; relevanceReason: string }>> {
    if (candidates.length === 0) {
      return [];
    }

    const prompt = `You are a product matching expert. Score how relevant each candidate product is as a competitor to the source product.

SOURCE PRODUCT (what we're finding competitors for):
- Title: ${source.title}
- Category: ${source.category}
- Price: $${source.price}
- Attributes: ${JSON.stringify(source.attributes)}

CANDIDATE PRODUCTS:
${candidates.map((c, i) => `
${i + 1}. ID: ${c.id}
   Title: ${c.title}
   Category: ${c.category}
   Price: $${c.price}
   Attributes: ${JSON.stringify(c.attributes)}
`).join('')}

For each candidate, provide a relevance score from 0.0 to 1.0 and a brief reason.
- 0.9-1.0: Excellent match (same product type, similar features)
- 0.7-0.8: Good match (same category, comparable features)
- 0.5-0.6: Moderate match (related category or some feature overlap)
- 0.3-0.4: Weak match (tangentially related)
- 0.0-0.2: Poor match (different product type entirely)

A "laptop stand" should NOT match a "phone case" or "laptop bag" - those are different product types!

Return ONLY a JSON array in this exact format:
[
  {"id": "COMP_001", "score": 0.85, "reason": "Brief explanation"},
  {"id": "COMP_002", "score": 0.45, "reason": "Brief explanation"}
]`;

    try {
      const response = await getOpenAIClient().chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are a product relevance scoring assistant. Always respond with valid JSON arrays only. Be strict about product type matching - a laptop stand is NOT similar to a phone case or laptop bag.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.2, // Low temperature for consistent scoring
        max_tokens: 1000,
      });

      const content = response.choices[0]?.message?.content?.trim() || '[]';

      try {
        // Handle potential markdown code blocks
        const cleanContent = content.replace(/```json\n?|\n?```/g, '').trim();
        const scores = JSON.parse(cleanContent) as Array<{ id: string; score: number; reason: string }>;

        // Map scores back to candidates
        return candidates.map(candidate => {
          const scoreData = scores.find(s => s.id === candidate.id);
          return {
            ...candidate,
            relevanceScore: scoreData?.score ?? 0,
            relevanceReason: scoreData?.reason ?? 'No score provided by LLM',
          };
        });
      } catch {
        console.warn('[LLM] Failed to parse relevance scores JSON');
        // Return candidates with default low scores
        return candidates.map(c => ({
          ...c,
          relevanceScore: 0.1,
          relevanceReason: 'Failed to parse LLM response',
        }));
      }
    } catch (error) {
      console.error('[LLM] Error scoring relevance:', error);
      throw error;
    }
  },

  /**
   * Select the best competitor from scored candidates using GPT
   * This provides final reasoning for why one product was chosen over others
   */
  async selectBestCompetitor(
    source: Product,
    scoredCandidates: Array<Product & { relevanceScore: number; relevanceReason: string }>
  ): Promise<{ selectedId: string; reasoning: string } | null> {
    if (scoredCandidates.length === 0) {
      return null;
    }

    // Pre-filter to top candidates
    const topCandidates = scoredCandidates
      .filter(c => c.relevanceScore >= 0.5)
      .sort((a, b) => b.relevanceScore - a.relevanceScore)
      .slice(0, 5);

    if (topCandidates.length === 0) {
      return null;
    }

    // If only one candidate, no need for LLM
    if (topCandidates.length === 1) {
      return {
        selectedId: topCandidates[0].id,
        reasoning: `Only qualifying candidate with score ${topCandidates[0].relevanceScore}: ${topCandidates[0].relevanceReason}`,
      };
    }

    const prompt = `You are selecting the BEST competitor product for benchmarking.

SOURCE PRODUCT:
- Title: ${source.title}
- Category: ${source.category}
- Price: $${source.price}
- Rating: ${source.rating} (${source.reviewCount} reviews)

TOP CANDIDATES (already scored for relevance):
${topCandidates.map((c, i) => `
${i + 1}. ID: ${c.id}
   Title: ${c.title}
   Price: $${c.price}
   Rating: ${c.rating} (${c.reviewCount} reviews)
   Relevance Score: ${c.relevanceScore}
   Why relevant: ${c.relevanceReason}
`).join('')}

Select the SINGLE BEST competitor. Consider:
1. Relevance score (most important)
2. Price similarity to source
3. Review count (more reviews = more established competitor)
4. Rating similarity

Return ONLY a JSON object:
{"selectedId": "COMP_XXX", "reasoning": "Detailed explanation of why this is the best competitor"}`;

    try {
      const response = await getOpenAIClient().chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are a product comparison expert. Select the single best competitor and explain why.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.1,
        max_tokens: 300,
      });

      const content = response.choices[0]?.message?.content?.trim() || '{}';

      try {
        const cleanContent = content.replace(/```json\n?|\n?```/g, '').trim();
        const result = JSON.parse(cleanContent) as { selectedId: string; reasoning: string };
        return result;
      } catch {
        // Fallback to highest scored candidate
        const best = topCandidates[0];
        return {
          selectedId: best.id,
          reasoning: `Selected highest scoring candidate (${best.relevanceScore}): ${best.relevanceReason}`,
        };
      }
    } catch (error) {
      console.error('[LLM] Error selecting best competitor:', error);
      // Fallback to highest scored
      const best = topCandidates[0];
      return {
        selectedId: best.id,
        reasoning: `Fallback selection - highest score: ${best.relevanceScore}`,
      };
    }
  },
};

/**
 * Check if OpenAI API key is configured
 */
export function isLLMConfigured(): boolean {
  return !!process.env.OPENAI_API_KEY;
}
