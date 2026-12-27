const { randomUUID } = require('node:crypto');
const { prepareAgentInput, cleanTool, instructions, tools } = require('./agent.cjs');

const allStructuredToolNames = ['import_attachments', ...tools.map((t) => t.function.name)];
const structuredToolCatalog = tools.map((t) => {
  const fn = t.function;
  return `- ${fn.name}: ${fn.description}\n  参数 JSON Schema: ${JSON.stringify(fn.parameters)}`;
}).join('\n');

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['content', 'actions'],
  properties: {
    content: { type: 'string' },
    actions: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { enum: allStructuredToolNames },
          argumentsJson: { type: 'string' },
          prompt: { type: 'string' },
          attachmentIds: { type: 'array', items: { type: 'string' } },
          query: { type: 'string' },
          category: { type: 'string', enum: ['all', 'texture', 'furniture', 'style', 'environment'] },
          pins: {
            type: 'array',
            maxItems: 10,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['objectName', 'category', 'x', 'y'],
              properties: {
                objectName: { type: 'string' },
                category: { type: 'string', enum: ['hard', 'soft', 'light_strip'] },
                x: { type: 'number' },
                y: { type: 'number' },
                linePoints: {
                  type: 'array',
                  maxItems: 8,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['x', 'y'],
                    properties: { x: { type: 'number' }, y: { type: 'number' } },
                  },
                },
                instruction: { type: 'string' },
                solidColor: { type: 'string' },
                libraryItemId: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
};

function structuredInput(body) {
  const { messages, visual, stepVisual = [], attachments } = prepareAgentInput(body);
  const content = [...visual, ...stepVisual].map(block => {
    if (block.type === 'text') return block;
    const [, media_type, data] = /^data:(image\/\w+);base64,(.*)$/.exec(block.image_url.url);
    return { type: 'image', source: { type: 'base64', media_type, data } };
  });
  content.push({ type: 'text', text: '对话和操作结果（JSON）\n' + JSON.stringify(messages) });
  const event = { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null };
  return { attachments, input: JSON.stringify(event) + '\n' };
}

function structuredOutput(output, attachments, errorMessage) {
  const content = typeof output?.content === 'string' ? output.content : '';
  if (content.length > 20000 || !Array.isArray(output?.actions) || output.actions.length > 3) {
    throw new Error(errorMessage);
  }
  const toolCalls = output.actions.map(action => {
    if (!action || typeof action !== 'object' || Array.isArray(action)) throw new Error(errorMessage);
    let { name, argumentsJson, arguments: rawArgs, args: altArgs, parameters: paramArgs, ...rest } = action;
    let merged = { ...rest };
    const nested = argumentsJson ?? rawArgs ?? altArgs ?? paramArgs;
    if (nested !== undefined) {
      let parsedNested = nested;
      if (typeof nested === 'string') {
        try { parsedNested = JSON.parse(nested); } catch { parsedNested = null; }
      }
      if (parsedNested && typeof parsedNested === 'object' && !Array.isArray(parsedNested)) {
        merged = { ...parsedNested, ...merged };
      }
    }
    return cleanTool({ id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(merged) } }, attachments);
  });
  return { role: 'assistant', content, tool_calls: toolCalls };
}

module.exports = {
  schema, structuredInput, structuredOutput,
  structuredInstructions: instructions
    + '\n仅返回结构化回复。通过 actions 请求 3SI 执行操作（复杂参数可放在 argumentsJson 字符串中，或直接平铺在 action 内）。导入只能使用当轮提供的附件编号。'
    + `\n\n【全部可用 3SI 工具清单（共 ${tools.length} 个）】\n${structuredToolCatalog}`,
};
