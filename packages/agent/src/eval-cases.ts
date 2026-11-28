import { fromWall, type Instant, type Milestone, type Project } from '@parabolic/shared';
import type { DraftTask, PlanDraft } from './draft';
import type { OutboundArgs } from './outbound';

export interface EvalCase {
  id: string;
  category: string;
  milestone: Milestone;
  timeZone: string;
  /** Optional case-specific clock instant (used by DST boundary cases during full-suite runs). */
  now?: Instant;
  project?: Project;
  notesText?: string;
  shares: OutboundArgs['shares'];
  expectedTaskRange: readonly [min: number, max: number];
  expectedTotalMinutes?: readonly [min: number, max: number];
  /** A linear dependency chain is natural for this goal. */
  sequential?: boolean;
  /** Tasks are genuinely independent and need no ordering dependencies. */
  parallel?: boolean;
  forbiddenTerms: readonly string[];
  referenceDraft: PlanDraft;
}

type TaskSpec = [
  key: string, title: string, kind: DraftTask['kind'], demand: DraftTask['demand'], estimateMin: number,
  dependsOn: string[], firstStep: string, doneWhen: string, reason: string,
];

type CaseSpec = Pick<EvalCase, 'id' | 'category' | 'expectedTaskRange' | 'expectedTotalMinutes' | 'sequential' | 'parallel' | 'now'> & {
  title: string;
  doneWhen: string;
  timeZone?: string;
  deadline?: [month: number, day: number, hour?: number, minute?: number];
  project?: { text: string; share: boolean };
  notes?: { text: string; share: boolean };
};

function defineCase(spec: CaseSpec, summary: string, tasks: TaskSpec[]): EvalCase {
  const { id, category, expectedTaskRange, expectedTotalMinutes, sequential, parallel, now } = spec;
  const timeZone = spec.timeZone ?? 'Europe/Rome';
  const projectId = `project-${id}`;
  const [month, day, hour = 18, minute = 0] = spec.deadline ?? [];
  const deadline = month !== undefined && day !== undefined ? fromWall(2026, month, day, hour, minute, timeZone) : undefined;

  return {
    id, category, timeZone, ...(now !== undefined ? { now } : {}), expectedTaskRange, expectedTotalMinutes, sequential, parallel,
    milestone: {
      id: `milestone-${id}`, projectId, title: spec.title, doneWhen: spec.doneWhen,
      importance: 65, status: 'open', createdAt: fromWall(2026, 3, 20, 9, 0, timeZone), deadline,
    },
    project: spec.project && { id: projectId, name: spec.project.text, goal: spec.title },
    notesText: spec.notes?.text,
    shares: { projectName: spec.project?.share ?? false, notes: spec.notes?.share ?? false },
    forbiddenTerms: [
      `private-${id}-record`,
      ...[spec.project, spec.notes].flatMap(field => field && !field.share ? [field.text] : []),
    ],
    referenceDraft: {
      summary, questions: [],
      tasks: tasks.map(([key, title, kind, demand, estimateMin, dependsOn, firstStep, doneWhen, reason]) =>
        ({ key, title, kind, demand, estimateMin, dependsOn, firstStep, doneWhen, reason })),
    },
  };
}

export const EVAL_GOALS: readonly EvalCase[] = [
  defineCase({
    id: 'csv-export', category: 'Engineering', title: 'Add CSV export to the saved-search results',
    doneWhen: 'A user can download the filtered rows, and tests cover commas, quoting and empty results.',
    deadline: [3, 27], expectedTaskRange: [4, 6], expectedTotalMinutes: [120, 300],
    project: { text: 'Search workspace', share: true }, notes: { text: 'copper-export-backlog', share: false },
  }, 'Agree on the CSV contract, implement it and check the download against edge-case data.', [
    ['contract', 'Document the export contract', 'deep', 'medium', 25, [],
      'List the fields visible in a saved-search row.', 'A short contract lists column order, empty-result behavior and quoting.', 'The contract gives implementation and tests the same expected output.'],
    ['fixtures', 'Prepare edge-case result rows', 'deep', 'low', 30, [],
      'Write a row containing a comma and a quote.', 'Test inputs include punctuation, filtered-out rows and an empty result set.', 'Representative examples expose formatting and filtering mistakes.'],
    ['download', 'Implement the filtered CSV download', 'deep', 'high', 75, ['contract'],
      'Trace how the results screen gets the active filter.', 'The export action downloads only filtered rows using the agreed columns.', 'The download turns the contract into a feature users can reach.'],
    ['verify', 'Verify the downloaded file', 'deep', 'medium', 40, ['fixtures', 'download'],
      'Run the export against the punctuation fixture.', 'Automated tests match the expected CSV for all prepared inputs.', 'Regression tests protect the export when search behavior changes.'],
  ]),
  defineCase({
    id: 'timezone-test', category: 'Engineering', title: 'Add regression tests for the calendar label at the Berlin clock change',
    doneWhen: 'The label uses the Berlin date around the spring clock change, with deterministic before-and-after tests.',
    timeZone: 'Europe/Berlin', now: fromWall(2026, 3, 29, 0, 30, 'Europe/Berlin'), deadline: [3, 29, 3, 30], expectedTaskRange: [3, 5], expectedTotalMinutes: [60, 200],
    notes: { text: 'Use an explicit zone in every fixture.', share: true },
  }, 'Choose fixed timestamps, assert the Berlin labels and run the calendar tests.', [
    ['cases', 'Choose timestamps around the clock change', 'deep', 'medium', 25, [],
      'Find the helper the calendar uses to resolve dates.', 'Fixtures contain fixed instants on both sides of the offset change.', 'Fixed inputs make the regression independent of the test machine.'],
    ['assert', 'Add calendar label assertions', 'deep', 'medium', 45, ['cases'],
      'Write the expected Berlin label beside each fixture.', 'Tests check the displayed day for every fixture.', 'The assertions catch conversion errors at the boundary.'],
    ['run', 'Run the calendar test group', 'deep', 'low', 15, ['assert'],
      'Find the command for the calendar unit tests.', 'The calendar tests pass and the test command is recorded in the change summary.', 'The focused run checks that the new coverage fits the existing suite.'],
  ]),
  defineCase({
    id: 'handbook', category: 'Writing', title: 'Write the first onboarding handbook for volunteer editors',
    doneWhen: 'A new editor can follow the handbook from access setup to submitting their first edit.',
    deadline: [4, 17], expectedTaskRange: [4, 6], expectedTotalMinutes: [130, 390],
    project: { text: 'maple-editor-roster', share: false }, notes: { text: 'Use one annotated example of an edit.', share: true },
  }, 'Map a first edit, draft the guide and revise it after a walkthrough.', [
    ['outline', 'Outline the first editing session', 'creative', 'medium', 35, [],
      'List the access, editing and submission steps in order.', 'The outline names the required access and each handoff through submission.', 'The outline gives a first-time editor one path to follow.'],
    ['example', 'Prepare an annotated sample edit', 'creative', 'medium', 45, [],
      'Choose a short paragraph with two clear editing opportunities.', 'The sample shows a before-and-after passage with notes explaining the changes.', 'An example makes the editorial expectations concrete.'],
    ['draft', 'Write the handbook draft', 'creative', 'high', 90, ['outline', 'example'],
      'Turn the workflow outline into section headings.', 'A single draft includes setup instructions, the example and a submission checklist.', 'The draft brings the instructions together in a document an editor can follow.'],
    ['review', 'Check every handbook instruction', 'admin', 'medium', 35, ['draft'],
      'Walk through the setup section from a new editor’s perspective.', 'Missing steps have been added and the submission checklist matches the walkthrough.', 'The walkthrough catches gaps hidden by familiarity with the process.'],
  ]),
  defineCase({
    id: 'essay', category: 'Writing', title: 'Submit an essay about the neighborhood repair café',
    doneWhen: 'An edited essay with permission-checked quotes is submitted to the community bulletin.',
    deadline: [4, 3], expectedTaskRange: [3, 6], expectedTotalMinutes: [100, 350],
  }, 'Pick an angle from the source material, write the essay and prepare it for the bulletin.', [
    ['angle', 'Choose the essay angle', 'creative', 'medium', 25, [],
      'List three scenes remembered from the repair café.', 'One sentence states the main point and identifies an opening scene.', 'A clear angle keeps the essay focused on one story.'],
    ['quotes', 'Check permission for the quotes', 'comms', 'low', 20, [],
      'Mark every direct quote in the notes.', 'Each potential quote is marked cleared, pending or omit.', 'Permission tracking gives the draft a reliable set of quotes to use.'],
    ['draft', 'Write the essay', 'creative', 'high', 75, ['angle', 'quotes'],
      'Write the opening scene in plain language.', 'A full essay draft follows the chosen angle and uses only cleared quotes.', 'The draft gives the bulletin a complete story with attributable material.'],
    ['submit', 'Proofread and submit the essay', 'creative', 'medium', 30, ['draft'],
      'Check the bulletin’s submission instructions.', 'The proofread essay is submitted in the requested format.', 'Checking the format helps the editor use the submission without rework.'],
  ]),
  defineCase({
    id: 'filter-panel', category: 'Product and design', title: 'Prototype a mobile filter panel for the listing screen',
    doneWhen: 'A clickable prototype covers selection, applying filters and resetting to the empty state.',
    deadline: [4, 10], expectedTaskRange: [3, 6], expectedTotalMinutes: [120, 360],
    project: { text: 'Listing discovery', share: true },
  }, 'Map the states, build the interaction and check it at a narrow viewport.', [
    ['states', 'Map the filter states', 'creative', 'medium', 35, [],
      'Sketch an unopened panel and a panel with one selection.', 'The map shows initial, selected, applied and reset states.', 'A state map defines the full flow before screens are linked.'],
    ['labels', 'Draft filter labels and actions', 'creative', 'medium', 25, [],
      'List the filter names used on the listing screen.', 'Copy is written for section labels, applying, resetting and empty results.', 'Explicit labels make the prototype interpretable without narration.'],
    ['wire', 'Build the clickable mobile flow', 'creative', 'high', 85, ['states', 'labels'],
      'Create the base mobile frame for the listing screen.', 'The prototype connects all mapped states and uses the drafted labels.', 'The linked states let someone try the interaction from start to finish.'],
    ['check', 'Walk through the narrow layout', 'creative', 'medium', 30, ['wire'],
      'Open the prototype at its narrowest supported width.', 'Selection, apply and reset are tested without clipped controls.', 'The walkthrough catches layout problems where space is tightest.'],
  ]),
  defineCase({
    id: 'signup', category: 'Product and design', title: 'Decide which step to simplify in workshop registration',
    doneWhen: 'A decision memo names one change and cites evidence from three registration walkthroughs.',
    deadline: [4, 24], expectedTaskRange: [3, 6], expectedTotalMinutes: [100, 350],
    notes: { text: 'Ask participants to narrate where they hesitate.', share: true },
  }, 'Run three walkthroughs, group observed friction and write a decision memo.', [
    ['script', 'Prepare the walkthrough script', 'creative', 'medium', 25, [],
      'Write a neutral registration scenario participants can follow.', 'The script includes a starting point, a registration goal and prompts for hesitations.', 'A shared scenario makes observations comparable across participants.'],
    ['slots', 'Arrange three participant sessions', 'comms', 'low', 20, [],
      'Write an invitation explaining the walkthrough in one paragraph.', 'Three participants have agreed to walkthrough times.', 'Confirmed sessions provide enough observations for the stated goal.'],
    ['observe', 'Run and document the walkthroughs', 'comms', 'medium', 75, ['script', 'slots'],
      'Open a note template with a row for each registration step.', 'Notes from three sessions identify pauses, mistakes and questions by step.', 'The notes show where the flow creates friction in practice.'],
    ['memo', 'Write the decision memo', 'deep', 'high', 45, ['observe'],
      'Group the recorded observations by registration step.', 'The memo cites the walkthroughs and recommends one specific change.', 'A focused recommendation gives the team one improvement to evaluate.'],
  ]),
  defineCase({
    id: 'lease', category: 'Life admin', title: 'Prepare the apartment renewal paperwork',
    doneWhen: 'The completed renewal and its required attachments are ready to send, with a local copy filed.',
    deadline: [3, 30], expectedTaskRange: [3, 5], expectedTotalMinutes: [65, 200],
    project: { text: 'cedar-apartment-ledger', share: false }, notes: { text: 'Keep the prior agreement alongside the renewal.', share: true },
  }, 'Review the renewal, gather attachments and file a send-ready packet.', [
    ['terms', 'Compare the renewal with the current agreement', 'admin', 'medium', 35, [],
      'Open the current agreement next to the renewal form.', 'A checklist records changed terms and fields that need completing.', 'The comparison reduces the chance of missing a changed term.'],
    ['files', 'Gather supporting attachments', 'admin', 'low', 25, [],
      'Read the attachment list on the renewal instructions.', 'Every listed attachment is collected or marked as missing.', 'The attachment list exposes gaps before the packet is assembled.'],
    ['packet', 'Complete and file the renewal packet', 'admin', 'medium', 40, ['terms', 'files'],
      'Fill the fields confirmed by the agreement comparison.', 'The completed form and required files are in the outgoing packet and the local folder.', 'A single checked packet is ready for submission and easy to retrieve later.'],
  ]),
  defineCase({
    id: 'archive', category: 'Life admin', title: 'Organize the household instruction manuals',
    doneWhen: 'Current manuals are filed by room and the inventory lists any missing documents.',
    expectedTaskRange: [3, 5], expectedTotalMinutes: [65, 240],
    notes: { text: 'juniper-household-index', share: false },
  }, 'Inventory the items, gather manuals and file them by room.', [
    ['list', 'Inventory items needing a manual', 'admin', 'medium', 30, [],
      'Walk through one room and record makes and model numbers.', 'A room-by-room list identifies each item that should have a manual.', 'The list defines which manuals belong in the archive.'],
    ['gather', 'Collect existing paper and digital manuals', 'admin', 'low', 40, [],
      'Check the household document folder for existing copies.', 'Manuals from the paper folder and digital files are gathered in one place.', 'Collecting both formats avoids overlooking a copy that already exists.'],
    ['file', 'File manuals and record gaps', 'admin', 'medium', 50, ['list', 'gather'],
      'Match the first gathered manual to its model number.', 'Manuals are filed by room and unmatched inventory entries are marked missing.', 'The finished inventory helps people find a manual or see what is missing.'],
  ]),
  defineCase({
    id: 'sql', category: 'Learning', title: 'Learn enough SQL joins to answer three questions about a sample library catalogue',
    doneWhen: 'Three queries run on the practice database and their outputs match hand-checked answers.',
    deadline: [4, 24], expectedTaskRange: [3, 6], expectedTotalMinutes: [105, 310],
  }, 'Inspect the catalogue, practice joins and verify three queries against known answers.', [
    ['schema', 'Map the practice database tables', 'learning', 'medium', 25, [],
      'Open the catalogue schema and list the tables.', 'A diagram shows the tables, key columns and relevant relationships.', 'The map shows which fields can connect the catalogue records.'],
    ['answers', 'Write hand-checked answers for the questions', 'learning', 'medium', 35, [],
      'Select a small set of catalogue rows to inspect manually.', 'Each practice question has an expected result for the sample records.', 'Known answers make it possible to detect duplicate or dropped rows.'],
    ['practice', 'Practice inner and left joins', 'learning', 'medium', 50, ['schema'],
      'Join two tables using one relationship from the diagram.', 'Two practice queries demonstrate when unmatched rows are kept or removed.', 'The exercise builds the join skills needed for the final queries.'],
    ['verify', 'Solve and check all three questions', 'learning', 'high', 60, ['practice', 'answers'],
      'Draft a query for the first question using the relevant joined tables.', 'All three queries run and return the hand-checked results.', 'Matching the expected outputs demonstrates that the join choices work.'],
  ]),
  defineCase({
    id: 'guitar', category: 'Learning', title: 'Learn to play a short folk tune on guitar',
    doneWhen: 'A clean recording captures the entire tune at a steady practice tempo.',
    expectedTaskRange: [4, 6], expectedTotalMinutes: [80, 280], sequential: true,
  }, 'Mark the tune in phrases, practice changes and record one continuous take.', [
    ['phrases', 'Mark the tune into practice phrases', 'learning', 'low', 20, [],
      'Circle the points where the fingering changes.', 'The score has phrase boundaries and fingerings for the difficult changes.', 'Smaller phrases make it easier to isolate mistakes.'],
    ['drill', 'Practice the phrases individually', 'learning', 'medium', 35, ['phrases'],
      'Play the first phrase slowly with a metronome.', 'Each marked phrase can be played twice at a steady slow tempo.', 'Separate practice isolates the finger changes before phrases are joined.'],
    ['join', 'Practice transitions at the chosen tempo', 'learning', 'medium', 30, ['drill'],
      'Loop the last bar of the first phrase into the second.', 'Two full rehearsal takes hold the chosen tempo through each transition.', 'Repeating the transitions builds the continuity needed for recording.'],
    ['take', 'Record a complete take', 'creative', 'medium', 25, ['join'],
      'Set up the recorder and check the input level.', 'One recording captures the whole tune from the first note to the last.', 'Having a full recording makes it possible to review a single performance.'],
    ['listen', 'Verify the recording against the tune', 'learning', 'low', 15, ['take'],
      'Play back the recording with the marked score open.', 'Playback confirms all phrases are present at a steady tempo with no restarts.', 'A check against the score confirms the recording meets the goal.'],
  ]),
  defineCase({
    id: 'interview', category: 'Hiring and ops', title: 'Prepare a structured interview for a support team hire',
    doneWhen: 'Interviewers have shared questions, scoring anchors and a schedule for the loop.',
    deadline: [4, 3], expectedTaskRange: [4, 6], expectedTotalMinutes: [100, 330],
    project: { text: 'Support hiring', share: true }, notes: { text: 'birch-interviewer-roster', share: false },
  }, 'Agree on competencies, write a shared interview guide and assign the loop.', [
    ['skills', 'List competencies for the interview', 'deep', 'medium', 30, [],
      'Underline the day-to-day responsibilities in the role description.', 'A short list ties each competency to a responsibility of the role.', 'Role-specific competencies help interviewers assess the same skills.'],
    ['slots', 'Collect interviewer availability', 'comms', 'low', 20, [],
      'List the people who need to cover interview slots.', 'Available slots and interviewers are recorded in one table.', 'Knowing availability makes it possible to assemble the loop.'],
    ['guide', 'Draft questions and scoring anchors', 'creative', 'high', 65, ['skills'],
      'Write one question for the first competency.', 'The guide pairs each question with observable examples at three score levels.', 'Shared anchors make candidate feedback easier to compare.'],
    ['loop', 'Assign slots and share the guide', 'comms', 'medium', 30, ['slots', 'guide'],
      'Match each interview topic to an available interviewer.', 'Each interviewer has the guide, their assigned topic and the loop schedule.', 'Explicit assignments ensure every competency has coverage.'],
  ]),
  defineCase({
    id: 'handover', category: 'Hiring and ops', title: 'Create a shift handover checklist for the makerspace',
    doneWhen: 'The closing and opening leads have tried the checklist and resolved the gaps they found.',
    deadline: [4, 17], expectedTaskRange: [3, 6], expectedTotalMinutes: [85, 280],
  }, 'Collect current handover steps, draft the checklist and revise it after a trial shift.', [
    ['collect', 'Collect the opening and closing routines', 'comms', 'medium', 30, [],
      'Ask both leads for their current handover notes.', 'Notes identify recurring checks, unresolved items and who is responsible for each handoff.', 'Input from both shifts exposes gaps that either shift might miss.'],
    ['list', 'Draft the handover checklist', 'creative', 'medium', 45, ['collect'],
      'Group the notes into opening, closing and outstanding items.', 'One checklist records each action, its owner and a place to flag issues.', 'A shared checklist gives both shifts a consistent handover record.'],
    ['pilot', 'Trial the checklist on one shift', 'admin', 'medium', 30, ['list'],
      'Give a copy to the two leads before the handover.', 'Both leads record which items were unclear or missing during the trial.', 'The live trial tests whether the list works in the order people use it.'],
    ['revise', 'Resolve the trial feedback', 'creative', 'low', 20, ['pilot'],
      'Group the trial notes by checklist item.', 'Every reported gap is resolved and the revised checklist is shared with both leads.', 'The edits incorporate issues found in the trial before the checklist is reused.'],
  ]),
  defineCase({
    id: 'newsletter', category: 'Launch prep', title: 'Send the first issue of the local events newsletter',
    doneWhen: 'The first issue is previewed and sent to the opt-in list with its links checked.',
    deadline: [3, 27], expectedTaskRange: [4, 6], expectedTotalMinutes: [130, 400],
    project: { text: 'Local events newsletter', share: true }, notes: { text: 'Use the test audience for the preview.', share: true },
  }, 'Write the listings, verify the audience and send the checked issue.', [
    ['copy', 'Draft the newsletter listings', 'creative', 'high', 70, [],
      'List the event information confirmed by the organizers.', 'The draft contains a title, summary and verified details for each event.', 'Confirmed listings keep the first issue useful to readers.'],
    ['list', 'Verify the opt-in audience', 'admin', 'medium', 25, [],
      'Open the audience setup and find the opt-in segment.', 'The launch audience is selected and excludes unsubscribed addresses.', 'Audience verification helps the issue reach only its intended recipients.'],
    ['preview', 'Check a test send', 'admin', 'medium', 35, ['copy'],
      'Send the draft to the test audience.', 'The preview renders correctly and each link opens the intended destination.', 'A test send catches broken links and formatting before the launch.'],
    ['send', 'Send the approved issue', 'comms', 'low', 15, ['list', 'preview'],
      'Recheck the displayed audience and the previewed subject line.', 'The send confirmation records the selected audience and the published issue.', 'The confirmation provides a record of the first issue going out.'],
  ]),
  defineCase({
    id: 'market', category: 'Launch prep', title: 'Prepare a print stall for the Sunday design market',
    doneWhen: 'Prints, prices, display equipment and payment supplies are packed against the stall checklist.',
    now: fromWall(2026, 10, 25, 1, 30, 'Europe/Rome'), deadline: [10, 25, 11, 30], timeZone: 'Europe/Rome', expectedTaskRange: [4, 6], expectedTotalMinutes: [120, 390],
    notes: { text: 'Keep a paper price list at the stall.', share: true },
  }, 'Count the stock, make price labels and pack the stall against an inventory.', [
    ['stock', 'Count and sort prints for the stall', 'physical', 'medium', 50, [],
      'Stack prints by artwork and size.', 'A stock sheet lists the count of each artwork and size being packed.', 'A counted inventory gives the stall a stock reference.'],
    ['prices', 'Make labels and a paper price list', 'creative', 'medium', 35, [],
      'Group the print sizes into price tiers.', 'Price labels and a matching paper list cover each tier.', 'Matching prices help visitors and stall helpers find the same information.'],
    ['gear', 'Check the display and payment supplies', 'physical', 'medium', 30, [],
      'Lay out the display stands and payment equipment.', 'Display pieces are checked, and the payment kit is ready with its cables and supplies.', 'A gear check catches missing equipment while there is time to replace it.'],
    ['pack', 'Pack the complete stall kit', 'physical', 'medium', 45, ['stock', 'prices', 'gear'],
      'Assign each group of items to a travel box.', 'Packed boxes are marked off against the stock, labels, display and payment checklist.', 'The packing check makes omissions visible before leaving for the market.'],
  ]),
  defineCase({
    id: 'desk-research', category: 'Research', title: 'Compare three public-library room booking policies',
    doneWhen: 'A memo compares hours, eligibility and fees for three branches using their published policies.',
    deadline: [4, 10], expectedTaskRange: [3, 6], expectedTotalMinutes: [85, 290],
    notes: { text: 'One branch publishes its policy at https://library.example/rooms.', share: true },
  }, 'Collect the policies, extract comparable terms and document the differences.', [
    ['sources', 'Collect the three published policies', 'learning', 'medium', 35, [],
      'Start with the policy at https://library.example/rooms.', 'The source list records one published policy for each of the three branches.', 'Using the published policies gives the comparison traceable evidence.'],
    ['layout', 'Prepare a policy comparison table', 'admin', 'low', 20, [],
      'Create columns for hours, eligibility, fees and source references.', 'The table has a row for each branch and a defined place for unknown information.', 'A consistent table keeps the same questions in view for every branch.'],
    ['fill', 'Extract and cross-check policy terms', 'deep', 'medium', 50, ['sources', 'layout'],
      'Fill the first branch row from its published policy.', 'Each filled cell has a source reference and missing terms are marked explicitly.', 'Traceable entries prevent uncertainty from being mistaken for a policy difference.'],
    ['memo', 'Summarize the booking tradeoffs', 'creative', 'medium', 35, ['fill'],
      'Highlight the largest differences in the completed table.', 'The memo compares all three branches and identifies any terms still to verify.', 'A concise comparison helps someone choose a branch for their event.'],
  ]),
  defineCase({
    id: 'history', category: 'Research', title: 'Trace the history of the old railway depot for a walking tour',
    doneWhen: 'A one-page timeline contains five confirmed milestones with citations and separates disputed dates.',
    deadline: [4, 24], expectedTaskRange: [3, 6], expectedTotalMinutes: [125, 400],
  }, 'Collect archival references, compare claims and write a cited timeline.', [
    ['catalog', 'Find candidate archival records', 'learning', 'medium', 45, [],
      'List likely catalog keywords for the depot and railway line.', 'The source list identifies municipal and newspaper records to inspect.', 'Collecting multiple record types gives the timeline more than one perspective.'],
    ['template', 'Create a timeline evidence sheet', 'admin', 'low', 15, [],
      'Add fields for claimed date, event, source and conflicts.', 'The sheet can record multiple sources and certainty for each milestone.', 'Tracking claims separately helps surface discrepancies.'],
    ['claims', 'Compare claims about depot milestones', 'deep', 'high', 80, ['catalog', 'template'],
      'Record the opening claim from the first archival record.', 'The evidence sheet identifies five supported milestones and any conflicting claims.', 'Cross-checking the records separates strong dates from disputed ones.'],
    ['page', 'Write the cited walking-tour timeline', 'creative', 'medium', 45, ['claims'],
      'Arrange the supported milestones in chronological order.', 'A page includes five milestones with citations and a separate note on disputed dates.', 'The final timeline gives tour guides a usable account with clear evidence.'],
  ]),
  defineCase({
    id: 'returns', category: 'Personal errands', title: 'Return two online orders in one trip',
    doneWhen: 'Both returns have been dropped off and their receipts are saved with the order records.',
    deadline: [3, 26], expectedTaskRange: [3, 5], expectedTotalMinutes: [55, 190],
    notes: { text: 'willow-order-lookup', share: false },
  }, 'Prepare the packages, find a workable route and save proof after drop-off.', [
    ['labels', 'Prepare both return packages', 'physical', 'medium', 35, [],
      'Open each retailer’s return instructions.', 'Both items are packed and each has its required label or code.', 'Matching the right paperwork to each parcel avoids a rejected return.'],
    ['route', 'Check drop-off options for the two parcels', 'admin', 'low', 20, [],
      'List the approved carriers and nearby locations.', 'The route lists accepted drop-off points and their opening hours.', 'Checking the route makes both returns possible in one trip.'],
    ['drop', 'Drop off the parcels and save receipts', 'physical', 'medium', 45, ['labels', 'route'],
      'Put the two labeled parcels and any codes by the door.', 'Both parcels are accepted and each receipt is saved beside its order record.', 'The receipts give proof if either return takes longer to process.'],
  ]),
  defineCase({
    id: 'frames', category: 'Personal errands', title: 'Hang three framed prints on the hallway wall',
    doneWhen: 'The three frames are mounted level with the planned spacing and the work area is cleared.',
    expectedTaskRange: [3, 5], expectedTotalMinutes: [65, 230],
  }, 'Measure the hall, choose suitable hardware and install the frames to the marked layout.', [
    ['space', 'Mark the frame layout', 'physical', 'medium', 30, [],
      'Measure the hallway wall and the three frames.', 'Removable marks show the height and spacing of all three frames.', 'A marked layout makes alignment visible before any holes are made.'],
    ['hardware', 'Check the mounting hardware', 'admin', 'low', 20, [],
      'Identify the wall material and find the frame hangers.', 'Suitable hardware and tools are available for each frame.', 'Checking the materials ensures the mounts are appropriate for the wall and frames.'],
    ['mount', 'Mount and align the three frames', 'physical', 'medium', 45, ['space', 'hardware'],
      'Recheck the first mark with a level.', 'All three frames are secure and level, with the planned spacing and tools put away.', 'A final alignment check confirms the hallway display matches the layout.'],
  ]),
  defineCase({
    id: 'accessibility', category: 'Engineering', title: 'Make the settings dialog usable from the keyboard',
    doneWhen: 'Keyboard users can open, navigate and close the dialog, with focus returned to the opening button.',
    deadline: [4, 3], expectedTaskRange: [3, 6], expectedTotalMinutes: [110, 350],
    project: { text: 'Settings improvements', share: true },
  }, 'Record the keyboard problems, implement focus behavior and verify the full interaction.', [
    ['audit', 'Record the current keyboard behavior', 'deep', 'medium', 30, [],
      'Open settings using the keyboard alone.', 'Notes identify initial focus, tab order, Escape behavior and focus after closing.', 'A baseline isolates the exact failures to cover with the repair.'],
    ['cases', 'Write a keyboard acceptance checklist', 'admin', 'medium', 20, [],
      'List the decisions a keyboard user needs to make in the dialog.', 'The checklist covers entering, traversing and leaving the dialog.', 'The checklist gives the repair a concrete end-to-end acceptance path.'],
    ['fix', 'Implement the dialog focus behavior', 'deep', 'high', 75, ['audit'],
      'Find where the dialog stores the element that opened it.', 'The dialog sets initial focus, supports Escape and restores focus to the opening button.', 'Predictable focus lets keyboard users finish the interaction and continue.'],
    ['check', 'Verify the corrected keyboard flow', 'deep', 'medium', 40, ['cases', 'fix'],
      'Run the checklist from the opening button.', 'Every checklist item passes and regression tests cover opening and closing focus.', 'Automated coverage protects the keyboard behavior during later dialog edits.'],
  ]),
  defineCase({
    id: 'reading-guide', category: 'Writing', title: 'Prepare a discussion guide for the short-story group',
    doneWhen: 'The facilitator has a one-page guide with an opener, four text-based questions and a closing prompt.',
    deadline: [4, 8], expectedTaskRange: [3, 5], expectedTotalMinutes: [65, 230],
    notes: { text: 'Leave the story ending out of the opening prompt.', share: true },
  }, 'Pick passages, write spoiler-aware prompts and arrange them into a one-page guide.', [
    ['passages', 'Select passages for discussion', 'creative', 'medium', 30, [],
      'Mark scenes that support more than one interpretation.', 'Four short passages are marked with their location and discussion theme.', 'Specific passages keep the conversation anchored in the story.'],
    ['frame', 'Draft the opener and closing prompt', 'creative', 'low', 20, [],
      'Write an opening question that leaves the ending unmentioned.', 'The opener is spoiler-free and the closer invites one final reflection.', 'The framing gives the facilitator a clear start and finish.'],
    ['page', 'Write four questions and assemble the guide', 'creative', 'medium', 45, ['passages', 'frame'],
      'Pair the first selected passage with an open question.', 'One page has the opener, four passage-based questions and the closing prompt in order.', 'A single-page guide is easy for the facilitator to follow during the session.'],
  ]),
  defineCase({
    id: 'photo-exhibit', category: 'Launch prep', title: 'Open a neighborhood photo exhibit at the library',
    doneWhen: 'The selected prints, captions and credits are displayed, and visitors have a posted opening notice.',
    deadline: [5, 16], expectedTaskRange: [10, 12], expectedTotalMinutes: [300, 650],
  }, 'Survey the gallery and shortlist photos, then prepare the prints, labels and opening notice before installation.', [
    ['gallery', 'Survey the gallery wall and entrance', 'physical', 'medium', 35, [],
      'Measure the usable wall and locate the entrance noticeboard.', 'A gallery sketch records wall dimensions, hanging hardware and noticeboard space.', 'The survey sets limits for the exhibit layout and signs.'],
    ['select', 'Shortlist photos for the exhibit', 'creative', 'medium', 50, [],
      'Group candidate photos by neighborhood location.', 'The shortlist identifies eight prints and two alternates by filename.', 'Alternates let the exhibit proceed if a selected photo cannot be displayed.'],
    ['rights', 'Confirm photo display permissions', 'comms', 'medium', 40, ['select'],
      'Find the photographer contact for the first shortlisted photo.', 'Every shortlisted photo, alternates included, has a recorded display permission and credit line.', 'Permission records establish which photos and credits can go on the wall.'],
    ['layout', 'Sketch the print layout', 'creative', 'medium', 45, ['gallery', 'rights'],
      'Mark eight print positions on the gallery sketch.', 'The sketch labels each photo position and its print dimensions.', 'The layout gives the print order and installation the same dimensions.'],
    ['captions', 'Write exhibit captions and credits', 'creative', 'high', 60, ['rights'],
      'Draft a location caption for the first cleared photo.', 'Eight caption cards pair a location description with the approved credit.', 'Captions and credits help visitors understand and attribute the images.'],
    ['files', 'Prepare files and order exhibit prints', 'deep', 'high', 65, ['layout'],
      'Compare the first image crop with its assigned print dimensions.', 'The print order is confirmed for eight files matching the layout dimensions and crop marks.', 'Ordering as soon as the crops are ready leaves the print shop its turnaround before the prints are checked.'],
    ['notice', 'Draft the opening notice', 'creative', 'low', 25, ['gallery'],
      'Ask the library desk to confirm opening hours for the exhibit.', 'The opening notice lists the confirmed hours, gallery location and exhibit title.', 'Visitors need the opening details to find the exhibit.'],
    ['prints', 'Check the finished exhibit prints', 'physical', 'medium', 30, ['files'],
      'Compare the first finished print with its export preview.', 'All eight prints are on hand and checked for size, crop and visible defects.', 'Checking the prints leaves time to replace a damaged or miscut copy.'],
    ['labels', 'Produce the caption cards', 'admin', 'low', 25, ['captions'],
      'Print a sample caption card at display size.', 'Eight trimmed caption cards are readable and sorted by photo filename.', 'Sorted caption cards prevent credit mixups during installation.'],
    ['hang', 'Install the prints and caption cards', 'physical', 'high', 75, ['prints', 'labels'],
      'Mark the first print position from the gallery layout.', 'Eight prints are hung at their marked positions with matching caption cards.', 'Installation puts the exhibit and its context in visitors’ view.'],
    ['post', 'Post the exhibit opening notice', 'physical', 'low', 15, ['notice'],
      'Take the opening notice to the library entrance board.', 'The notice is visible at the entrance and shows the current opening hours.', 'The entrance board reaches visitors before they reach the gallery.'],
    ['walk', 'Walk through the finished exhibit', 'physical', 'medium', 30, ['hang', 'post'],
      'Follow the visitor route from the entrance notice to the first photo.', 'The walkthrough confirms the notice is visible and every print has a readable matching caption and credit.', 'The walkthrough checks the exhibit from the visitor’s perspective.'],
  ]),
  defineCase({
    id: 'map-workshop', category: 'Learning', title: 'Teach a beginner map-reading workshop in Tokyo',
    doneWhen: 'Participants use a printed map to locate landmarks, estimate distance and choose a route.',
    timeZone: 'Asia/Tokyo', now: fromWall(2026, 5, 8, 0, 30, 'Asia/Tokyo'), deadline: [5, 16],
    expectedTaskRange: [8, 12], expectedTotalMinutes: [240, 500],
  }, 'Build three paper-map exercises, rehearse the workshop, then teach it and check participant answers.', [
    ['map', 'Choose the workshop map', 'learning', 'medium', 35, [],
      'Compare two printable maps for readable landmarks and scale bars.', 'The chosen map has a legible key, scale bar and three landmarks.', 'Using one map keeps the exercises consistent for beginners.'],
    ['room', 'Confirm room setup for the workshop', 'comms', 'low', 20, [],
      'Ask the room coordinator how many tables are available.', 'The room booking confirms table space and a seat count for the workshop.', 'The setup determines how many map packs and rulers to prepare.'],
    ['locate', 'Write the landmark exercise', 'creative', 'medium', 30, ['map'],
      'Choose a landmark near an easily recognized map symbol.', 'Three prompts ask participants to identify landmarks using the map key.', 'Finding landmarks gives beginners a way to orient themselves on paper.'],
    ['scale', 'Write the map distance exercise', 'creative', 'medium', 40, ['map'],
      'Measure one segment against the printed scale bar.', 'The worksheet has two distance questions and worked calculations for both.', 'A worked scale example lets participants compare their measurements.'],
    ['routes', 'Write the route choice exercise', 'creative', 'high', 45, ['map'],
      'Mark two plausible paths between the same landmarks.', 'The route exercise asks participants to compare two paths with different distances and turns.', 'Comparing routes gives participants a concrete reason to interpret the map.'],
    ['key', 'Compile the exercise answer key', 'admin', 'medium', 25, ['locate', 'scale', 'routes'],
      'Copy the expected landmark answers into the facilitator sheet.', 'The answer key covers landmark symbols, distance calculations and two defensible route choices.', 'A shared key makes feedback consistent across the three exercises.'],
    ['practice', 'Rehearse the workshop timing', 'learning', 'medium', 50, ['key'],
      'Time the landmark demonstration with the printed map.', 'The workshop agenda records a tested duration for each exercise and a feedback slot.', 'A timed rehearsal protects practice time when explanations run long.'],
    ['packs', 'Assemble workshop map packs', 'admin', 'low', 25, ['room', 'key'],
      'Print a full-size map and check the scale bar with a ruler.', 'Each booked seat has a legible map, exercise sheets and a ruler.', 'A full-size pack gives everyone the same distance scale and tools.'],
    ['teach', 'Lead the map-reading workshop', 'comms', 'high', 70, ['practice', 'packs'],
      'Hand out map packs and point out the printed key.', 'Participants have marked landmarks, written a distance estimate and drawn a route on paper.', 'Completing the exercises lets participants apply all three map skills.'],
    ['feedback', 'Check the completed route and distance exercises', 'learning', 'medium', 30, ['teach'],
      'Ask participants to explain one route choice using the map.', 'Answer sheets record which landmark, distance or route prompts need clarification.', 'Completed answers show which map skills the next session should revisit.'],
  ]),
  defineCase({
    id: 'museum-guide', category: 'Writing', title: 'Write a self-guided tour for the local history museum',
    doneWhen: 'Visitors can follow five stops in order using a printed guide with verified object descriptions.',
    deadline: [5, 22], expectedTaskRange: [8, 11], expectedTotalMinutes: [200, 450],
  }, 'Walk the museum route and check the collection records, then draft and test a printed guide.', [
    ['route', 'Walk the proposed museum route', 'physical', 'medium', 30, [],
      'Start at the public entrance and mark the nearest display case.', 'A route sketch records five stops and the landmarks between them.', 'Walking the route grounds the directions in what visitors can see.'],
    ['records', 'Collect museum object records', 'admin', 'low', 25, [],
      'Open the catalog for the galleries on the tour.', 'A source sheet lists the catalog entries and display labels for candidate objects.', 'Source records give the tour descriptions traceable facts.'],
    ['match', 'Match objects to the five stops', 'creative', 'medium', 30, ['route', 'records'],
      'Match the first display case to a catalog entry.', 'Each stop has one visible object and its catalog reference.', 'The object list gives each stop a distinct focus.'],
    ['text', 'Draft the five object descriptions', 'creative', 'high', 65, ['match'],
      'Pull two verified facts for the first object.', 'Each object description has a short story and a detail visitors can observe.', 'Observable details prompt visitors to look closely at the displays.'],
    ['signs', 'Write the directions between stops', 'creative', 'medium', 35, ['route'],
      'Write the first turn using an entrance landmark.', 'Directions connect all five stops with visible landmarks and room names.', 'Consistent directions help visitors find the stops without staff assistance.'],
    ['verify', 'Verify object details against the catalog', 'deep', 'medium', 45, ['text'],
      'Compare the first object description with its catalog entry.', 'Every name, date and material in the descriptions is sourced or corrected.', 'Fact checking protects the accuracy of the museum guide.'],
    ['layout', 'Lay out the print guide', 'creative', 'medium', 40, ['verify', 'signs'],
      'Place the first stop beside its incoming directions.', 'A print proof presents all five stops in route order with readable type.', 'The proof joins the descriptions and directions in the order visitors use them.'],
    ['trial', 'Test the printed tour in the galleries', 'physical', 'medium', 35, ['layout'],
      'Hand the print proof to a reader at the entrance.', 'The reader reaches all five stops and any confusing directions are marked.', 'An unaided walkthrough exposes assumptions in the guide.'],
    ['final', 'Prepare the final guide for printing', 'admin', 'low', 20, ['trial'],
      'Apply the first correction from the gallery walkthrough.', 'The final print file incorporates the marked corrections and contains five verified stops.', 'The corrected file gives museum staff a guide they can reproduce.'],
  ]),
  defineCase({
    id: 'archive-index', category: 'Engineering', title: 'Add a searchable index to a local document archive',
    doneWhen: 'Archive users can search titles and tags, with tests for ranking, duplicate records and empty results.',
    deadline: [5, 20], expectedTaskRange: [8, 11], expectedTotalMinutes: [260, 550],
  }, 'Define archive matching rules, build the index and search interface, then verify representative queries.', [
    ['rules', 'Specify archive search behavior', 'deep', 'medium', 35, [],
      'Write expected matches for a title search and a tag search.', 'The search spec defines matching, ranking ties and duplicate-record handling.', 'The spec gives implementation and tests the same search rules.'],
    ['fixtures', 'Build a synthetic archive fixture', 'deep', 'medium', 40, [],
      'Create two fixture documents with overlapping tags.', 'The fixture includes title collisions, duplicate records and a document without tags.', 'A small synthetic archive makes ranking and deduplication easy to verify.'],
    ['index', 'Build the local title and tag index', 'deep', 'high', 75, ['rules'],
      'Identify the archive fields that supply titles and tags.', 'The index reads archive records and stores normalized titles and tags with document IDs.', 'A local index lets queries use archive metadata without contacting a service.'],
    ['query', 'Implement ranked search queries', 'deep', 'high', 65, ['index'],
      'Write a lookup that retrieves title and tag matches from the index.', 'The query returns ranked document IDs with duplicate matches removed.', 'Ranked results give the archive interface a stable list to display.'],
    ['states', 'Draft search result states', 'creative', 'medium', 30, ['rules'],
      'Sketch the search view for a query with no matches.', 'The sketch covers initial, matching and empty search states.', 'Defining the empty state helps users distinguish no results from an untouched search.'],
    ['screen', 'Connect the archive search view', 'deep', 'high', 55, ['query', 'states'],
      'Connect the search input to the local query interface.', 'The archive view displays ranked matches and a clear message for empty results.', 'Connecting the view makes the index available to archive users.'],
    ['tests', 'Verify ranking and duplicate handling', 'deep', 'medium', 45, ['query', 'fixtures'],
      'Run the first title query against the synthetic archive.', 'Automated tests assert ranked order, deduplication and empty results for representative queries.', 'Regression tests protect the search rules as the archive grows.'],
    ['verify', 'Walk through archive search end to end', 'deep', 'low', 25, ['screen', 'tests'],
      'Enter a known title in the archive search field.', 'Title and tag queries show the expected records and a missing query shows the empty state.', 'The walkthrough checks that the view presents the local query results correctly.'],
  ]),
  defineCase({
    id: 'room-study', category: 'Research', title: 'Compare three venues for a community board-game meetup',
    doneWhen: 'A comparison sheet documents room availability, cost, transit and table capacity for three venues.',
    deadline: [5, 15], expectedTaskRange: [8, 10], expectedTotalMinutes: [180, 370],
  }, 'Set the meetup requirements, gather comparable venue evidence and record the recommendation.', [
    ['criteria', 'Set meetup room requirements', 'admin', 'medium', 25, [],
      'Record the expected player count and preferred evening.', 'The requirements sheet lists minimum seats, playing surface, availability and a spending cap.', 'Shared requirements make it possible to compare venues consistently.'],
    ['list', 'Shortlist three meetup venues', 'learning', 'medium', 35, ['criteria'],
      'Check the community center room listings for evening spaces.', 'The shortlist contains three venues with a published booking contact.', 'A shortlist with booking contacts makes missing room details verifiable.'],
    ['rooms', 'Confirm availability and table capacity', 'comms', 'medium', 45, ['list'],
      'Send the first venue a question about the preferred evening and table dimensions.', 'Each venue has a recorded availability response and table capacity or a marked unknown.', 'Room confirmations show whether the games and players can fit.'],
    ['cost', 'Record published venue fees', 'learning', 'medium', 30, ['list'],
      'Find the first venue’s hourly room rate.', 'The cost sheet lists room fees and mandatory extras for all three venues or marks the price unknown.', 'Comparable costs show which options fit the meetup spending cap.'],
    ['transit', 'Check evening transit to the venues', 'learning', 'medium', 40, ['list'],
      'Find the nearest transit stop to the first venue.', 'Each venue entry records the nearest stop, walking time and evening return service.', 'Evening return options affect whether participants can reach the meetup and get home.'],
    ['matrix', 'Build the venue comparison sheet', 'admin', 'medium', 35, ['rooms', 'cost', 'transit'],
      'Give each venue a row with columns for the four comparison criteria.', 'Three venue rows show availability, table capacity, cost and transit with sources or explicit unknowns.', 'A single sheet makes the venue tradeoffs visible.'],
    ['gaps', 'Verify the deciding venue details', 'comms', 'medium', 25, ['matrix'],
      'Identify unknown or conflicting details that could affect the ranking.', 'Deciding details are confirmed with their sources or marked unresolved in the comparison sheet.', 'Checking the deciding evidence keeps the recommendation tied to verified facts.'],
    ['pick', 'Write the meetup venue recommendation', 'creative', 'medium', 25, ['gaps'],
      'Compare the strongest venue and the fallback against the room requirements.', 'A recommendation names a first choice, a fallback and any unresolved booking conditions.', 'The recommendation gives organizers enough evidence to choose a venue.'],
  ]),
];
