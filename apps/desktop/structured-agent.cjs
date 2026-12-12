const { randomUUID } = require('node:crypto');
const { prepareAgentInput, cleanTool, instructions } = require('./agent.cjs');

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
          name: { enum: ['read_project', 'set_prompt', 'render_image', 'import_attachments', 'generate_canvas_image', 'edit_canvas_image', 'search_library', 'annotate_live_viewport'] },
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
                category: { type: 'string', enum: ['hard', 'soft'] },
                x: { type: 'number' },
                y: { type: 'number' },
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
  const { messages, visual, attachments } = prepareAgentInput(body);
  const content = visual.map(block => {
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
    let { name, arguments: rawArgs, args: altArgs, parameters: paramArgs, ...rest } = action;
    let merged = { ...rest };
    const nested = rawArgs ?? altArgs ?? paramArgs;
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
  structuredInstructions: instructions + '\n仅返回结构化回复。通过 actions 请求 3SI 处理操作。导入只能使用当轮提供的附件编号。',
};
