export const BUILTIN_SKILLS = [
  { id: 'plan', prompt: 'Enter Plan mode: read memory/plan_sop.md, follow Explore → Plan → Execute → Verify flow for the task I describe next.' },
  { id: 'goal', prompt: 'Enter Goal mode: read L3 goal mode SOP, autonomously achieve the goal I describe next.' },
  { id: 'autonomous', prompt: 'Enter autonomous mode: read memory/autonomous_operation_sop.md, select or plan tasks, execute independently and produce a report.' },
  { id: 'hive', prompt: 'Start Goal Hive mode: follow hive SOP, spawn multiple workers to collaboratively achieve my next goal.' },
  { id: 'review', prompt: 'Enter reviewer mode: rigorously critique the latest output, check each item and report issues.' },
  { id: 'findwork', prompt: 'Analyze my situation using the autonomous planning approach, generate a batch of TODOs that would interest me.' },
];
