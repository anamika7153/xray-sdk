/**
 * Competitor Selection Pipeline Example
 *
 * Demonstrates using the X-Ray SDK to debug a multi-step
 * competitor selection pipeline with REAL LLM calls via OpenAI.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

import { XRay } from '@xray/sdk';
import {
  sourceProduct,
  searchCatalog,
  productCatalog,
  type Product,
} from './data.js';
import { llmService, isLLMConfigured } from './llm-service.js';

// Load environment variables
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// Initialize X-Ray SDK
const xray = new XRay({
  endpoint: process.env.XRAY_API_ENDPOINT || 'http://localhost:3000/api/v1',
  enabled: process.env.XRAY_ENABLED !== 'false',
  timeout: parseInt(process.env.XRAY_TIMEOUT || '5000', 10),
  onError: (process.env.XRAY_ON_ERROR as 'log' | 'throw' | 'ignore') || 'log',
});

/**
 * Find the best competitor product for a given source product
 * Uses real OpenAI LLM calls for keyword generation and relevance scoring
 */
async function findCompetitor(product: Product): Promise<{
  competitor: (Product & { relevanceScore: number; relevanceReason: string }) | null;
  traceId: string;
}> {
  console.log('\n' + '='.repeat(60));
  console.log(`Finding competitor for: ${product.title}`);
  console.log('='.repeat(60));

  // Start trace
  const trace = await xray.startTrace({
    pipeline: 'competitor_selection',
    input: {
      productId: product.id,
      title: product.title,
      category: product.category,
      price: product.price,
    },
    metadata: {
      brand: product.brand,
      runType: 'production',
      llmModel: 'gpt-4o-mini',
    },
  });

  console.log(`\nTrace ID: ${trace.getId()}`);

  // Step 1: Generate keywords using LLM
  console.log('\n[Step 1] Generating keywords with GPT...');
  const keywords = await trace.step({
    name: 'generate_keywords',
    type: 'llm',
    input: { title: product.title, category: product.category, attributes: product.attributes },
    execute: async (ctx) => {
      const result = await llmService.generateKeywords(product);
      ctx.setReasoning(
        `GPT-4o-mini generated ${result.length} search keywords from product title, category, and attributes`
      );
      ctx.setMetrics({ keyword_count: result.length });
      console.log(`   Keywords: ${result.join(', ')}`);
      return result;
    },
  });

  // Step 2: Search catalog
  console.log('\n[Step 2] Searching catalog...');
  const candidates = await trace.step({
    name: 'search_candidates',
    type: 'search',
    input: { keywords },
    execute: async (ctx) => {
      const results = searchCatalog(keywords);
      ctx.setReasoning(`Found ${results.length} products matching keywords in catalog`);
      ctx.setMetrics({ result_count: results.length, catalog_size: productCatalog.length });
      console.log(`   Found ${results.length} candidate products`);
      return results;
    },
  });

  // Step 3: Filter by price range (50% to 150% of source price)
  console.log('\n[Step 3] Filtering by price range...');
  const minPrice = product.price * 0.5;
  const maxPrice = product.price * 1.5;

  const priceFiltered = await trace.filterStep({
    name: 'filter_by_price',
    input: candidates,
    filter: (c) => {
      if (c.price < minPrice) {
        return { exclude: true, reason: `Price $${c.price} below min $${minPrice.toFixed(2)}` };
      }
      if (c.price > maxPrice) {
        return { exclude: true, reason: `Price $${c.price} above max $${maxPrice.toFixed(2)}` };
      }
      return { exclude: false };
    },
    getRef: (c) => c.id,
    captureMode: 'full',
  });

  console.log(`   ${candidates.length} -> ${priceFiltered.length} (removed ${candidates.length - priceFiltered.length})`);

  // Step 4: Filter by rating (minimum 3.5)
  console.log('\n[Step 4] Filtering by rating...');
  const ratingFiltered = await trace.filterStep({
    name: 'filter_by_rating',
    input: priceFiltered,
    filter: (c) => {
      if (c.rating < 3.5) {
        return { exclude: true, reason: `Rating ${c.rating} below minimum 3.5` };
      }
      return { exclude: false, score: c.rating };
    },
    getRef: (c) => c.id,
    captureMode: 'full',
  });

  console.log(`   ${priceFiltered.length} -> ${ratingFiltered.length} (removed ${priceFiltered.length - ratingFiltered.length})`);

  // Step 5: LLM Relevance Scoring using GPT
  console.log('\n[Step 5] Scoring relevance with GPT...');
  const scored = await trace.step({
    name: 'llm_relevance_scoring',
    type: 'llm',
    input: { sourceProduct: product, candidateCount: ratingFiltered.length },
    execute: async (ctx) => {
      const results = await llmService.scoreRelevance(product, ratingFiltered);

      // Record each candidate's score
      for (const r of results) {
        const status = r.relevanceScore >= 0.5 ? 'included' : 'excluded';
        ctx.addCandidate(
          r.id,
          status,
          status === 'excluded' ? `Score ${r.relevanceScore} below 0.5 threshold: ${r.relevanceReason}` : undefined,
          r.relevanceScore
        );
      }

      const passing = results.filter(r => r.relevanceScore >= 0.5);
      const avgScore = results.length > 0
        ? Math.round((results.reduce((sum, r) => sum + r.relevanceScore, 0) / results.length) * 100) / 100
        : 0;

      ctx.setReasoning(
        `GPT-4o-mini scored ${results.length} candidates; ${passing.length} passed 0.5 threshold`
      );
      ctx.setMetrics({
        input_count: results.length,
        output_count: passing.length,
        filtered_count: results.length - passing.length,
        avg_score: avgScore,
      });

      console.log(`   ${ratingFiltered.length} -> ${passing.length} passed relevance threshold`);

      // Log individual scores
      for (const r of results) {
        const status = r.relevanceScore >= 0.5 ? '✓' : '✗';
        console.log(`   ${status} ${r.id}: ${r.relevanceScore} - ${r.relevanceReason}`);
      }

      return passing;
    },
  });

  // Step 6: Select best match using LLM
  console.log('\n[Step 6] Selecting best match with GPT...');
  const selected = await trace.step({
    name: 'select_best',
    type: 'llm',
    input: { candidateCount: scored.length },
    execute: async (ctx) => {
      if (scored.length === 0) {
        ctx.setReasoning('No candidates remaining after filtering');
        return null;
      }

      const selectionResult = await llmService.selectBestCompetitor(product, scored);

      if (!selectionResult) {
        ctx.setReasoning('LLM could not select a best competitor');
        return null;
      }

      const best = scored.find(c => c.id === selectionResult.selectedId);
      if (!best) {
        // Fallback to highest scored if LLM returned unknown ID
        const fallback = scored.sort((a, b) => b.relevanceScore - a.relevanceScore)[0];
        ctx.addCandidate(fallback.id, 'selected', undefined, fallback.relevanceScore);
        ctx.setReasoning(`Fallback selection: ${fallback.id} with score ${fallback.relevanceScore}`);
        ctx.setMetrics({
          input_count: scored.length,
          selected_score: fallback.relevanceScore,
          selected_reviews: fallback.reviewCount,
        });
        return fallback;
      }

      ctx.addCandidate(best.id, 'selected', undefined, best.relevanceScore);
      ctx.setReasoning(selectionResult.reasoning);
      ctx.setMetrics({
        input_count: scored.length,
        selected_score: best.relevanceScore,
        selected_reviews: best.reviewCount,
      });

      return best;
    },
  });

  // End trace
  await trace.end({
    output: selected ? {
      competitorId: selected.id,
      competitorTitle: selected.title,
      relevanceScore: selected.relevanceScore,
    } : null,
    status: selected ? 'completed' : 'failed',
  });

  if (selected) {
    console.log('\n' + '-'.repeat(60));
    console.log('SELECTED COMPETITOR:');
    console.log(`  ID: ${selected.id}`);
    console.log(`  Title: ${selected.title}`);
    console.log(`  Price: $${selected.price}`);
    console.log(`  Rating: ${selected.rating}`);
    console.log(`  Relevance Score: ${selected.relevanceScore}`);
    console.log(`  Reason: ${selected.relevanceReason}`);
    console.log('-'.repeat(60));
  } else {
    console.log('\n[!] No suitable competitor found');
  }

  return {
    competitor: selected,
    traceId: trace.getId(),
  };
}

/**
 * Run the demo
 */
async function main() {
  console.log('X-Ray SDK Demo: Competitor Selection Pipeline');
  console.log('=============================================');
  console.log('Using REAL OpenAI LLM calls (gpt-4o-mini)\n');

  // Check if OpenAI API key is configured
  if (!isLLMConfigured()) {
    console.error('ERROR: OPENAI_API_KEY is not set in .env file');
    console.error('Please add your OpenAI API key to the .env file:');
    console.error('  OPENAI_API_KEY=sk-your-api-key-here');
    process.exit(1);
  }

  console.log('Source Product:');
  console.log(`  ID: ${sourceProduct.id}`);
  console.log(`  Title: ${sourceProduct.title}`);
  console.log(`  Category: ${sourceProduct.category}`);
  console.log(`  Price: $${sourceProduct.price}`);
  console.log(`  Rating: ${sourceProduct.rating}`);

  try {
    const result = await findCompetitor(sourceProduct);

    console.log('\n\n=============================================');
    console.log('DEBUGGING INFO');
    console.log('=============================================');
    console.log(`\nTo debug this trace, query the API:`);
    console.log(`  curl http://localhost:3000/api/v1/debug/${result.traceId}`);
    console.log(`\nOr view the trace:`);
    console.log(`  curl http://localhost:3000/api/v1/traces/${result.traceId}`);
    console.log(`\nTo find aggressive filters across all pipelines:`);
    console.log(`  curl "http://localhost:3000/api/v1/search/steps?type=filter&metrics=filtered_percentage:gte:50"`);
  } catch (error) {
    console.error('Error running demo:', error);
    process.exit(1);
  }
}

main();
