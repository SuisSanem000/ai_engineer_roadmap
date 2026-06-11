# Role, Culture & Questions to Ask

---

## Questions They'll Ask You

### "Why are you interested in this role specifically?"

I want to work at the intersection of AI integration and legal/professional software where reliability genuinely matters. I've already shipped a legal-doc automation system — I understand the domain, the trust bar, and the technical challenges specific to it. The AI Squad at use.ai is doing exactly the kind of multi-model, multi-product integration work I want to get depth in. Self-funded, product-focused, tight team — that's an environment where engineers have real ownership, not ticket-closers.

The breadth here is also appealing. You ship use.ai but also zendocs, clarity check, myiq, paynext — different problem domains, likely different AI usage patterns. That's a more interesting engineering surface than a single narrow product.

---

### "How do you work in a team? What's your collaboration style?"

I prefer async communication for context-heavy questions (write it down, let people respond when they have focus) and sync for decisions and unblocking. I write things down — design decisions, tradeoffs considered, what I decided and why — because it saves having the same conversation multiple times.

With a senior engineer like Matthew, I'd be direct about what I know and what I don't. I don't perform false confidence. When I'm in unfamiliar territory I say so, ask good questions, and move quickly once I have context.

I'm comfortable being the person who pushes back if I think a direction is wrong — but I pick my battles and I can execute on decisions I disagree with once the call is made.

---

### "What does your ideal working environment look like?"

- I do my best work when I have ownership of a problem end-to-end — design through deploy.
- I like tight feedback loops: ship, observe, adjust. Long planning cycles frustrate me.
- I want to work with engineers who care about the craft, not just the ticket count.
- I don't need hand-holding on day-to-day work, but I want access to experienced engineers when I'm in genuinely unfamiliar territory.

---

### "Where do you want to be in 2–3 years?"

I want to be someone the team turns to for AI integration architecture decisions — the person who knows which patterns hold up under production pressure and why. I'm not trying to move into management on that timeline. I want depth in the AI engineering domain specifically: orchestration, evaluation, reliability at scale, the tradeoffs between different model providers and deployment strategies.

---

### "What's your experience with [specific tool/framework they use]?"

If they name something you haven't used: "I haven't used [X] in production, but I understand the problem it solves because I've built the equivalent myself. Walk me through how your team uses it — I'll pick it up quickly."

If they name something you've studied: "I've worked through it in detail and built parallel implementations, but haven't taken it to production yet. I'd want [1–2 weeks] to get up to speed on your specific patterns."

Don't bluff. Matthew has 30 years of experience. He will find the edge.

---

### "This is a junior-to-mid role. How do you see yourself relative to the team?"

I'm realistic about where I sit. I've built production systems, I have strong fundamentals, and I've shipped AI integration work in a domain directly relevant to your products. What I don't have is years of operating large-scale distributed systems or deep team collaboration on a codebase I didn't create.

I'll contribute immediately on AI integration tasks — that's where I have the most transferable depth. For the areas where I'm newer (large existing codebase, team process, infrastructure at your scale), I expect a ramp. I learn fast when I have context, and I ask good questions when I don't.

---

## Questions You Should Ask Matthew (~30 min segment)

Pick 2–3. Let the conversation guide which ones are most natural.

### About the technical work:
1. **"What does a typical AI integration problem look like for the squad right now — is it mostly building new capabilities, improving reliability of existing ones, or cost optimization?"** *(Good opening — surfaces what they actually do day-to-day.)*

2. **"When you integrate a new model or a new AI feature, what does your evaluation and testing pipeline look like? How do you measure whether a change made things better?"** *(Shows you care about the thing most teams skip. Expect Matthew to light up on this.)*

3. **"What's the biggest reliability challenge you've run into with LLM integrations in production? What solved it — or what didn't?"** *(Gets him talking about real problems. Listen hard — this tells you the actual hard parts of the job.)*

4. **"How much autonomy do engineers on the squad have over technical decisions — architecture, model choice, prompt design? Or does that flow through the lead?"** *(Tells you how the team actually works.)*

5. **"What does the observability story look like for your AI calls? Do you have structured logging of prompts and responses, or is that an area you're still building out?"** *(If they don't have this, it's an immediate contribution you could make.)*

### About onboarding and the first 90 days:
6. **"What would a successful first 3 months look like for someone in this role?"** *(Direct and practical. Matthew will have a concrete answer.)*

7. **"Is there an existing project or problem I'd be dropped into right away, or would I be ramping on the codebase for a few weeks first?"**

---

## Questions for the Managing Director (~15 min segment)

Pick 1–2. Keep them forward-looking — the MD is thinking about product and company direction more than day-to-day engineering.

1. **"How does use.ai think about AI as a competitive advantage versus a commodity feature? Is the goal to build proprietary AI capabilities or to be the best at integrating third-party models?"** *(Tells you the strategic direction. Also shows you're thinking beyond implementation.)*

2. **"What's the product bet that excites you most in the next 12 months? Where is the AI squad's work most critical to that?"** *(Gets them talking about the future, shows you're invested in the company's direction.)*

3. **"How does the company think about the AI engineering role evolving as the models themselves get more capable? Does the value shift toward orchestration, evaluation, product intuition — or something else?"** *(Signals you're thinking long-term.)*

---

## Red Flags to Watch For

- **"We move fast and break things"** — fine for features, concerning for legal-tech. Ask how they handle bugs in AI output that affect legal documents.
- **Vague answer to the evaluation question** — if they don't have a clear answer to how they test LLM behavior, that's technical debt you'd be walking into.
- **The AI squad does mostly prompt writing** — nothing wrong with it, but at this stage you want architecture and integration work, not purely prompt iteration.
- **No clear ownership model** — "everyone works on everything" without clearer ownership structures often means no one owns the reliability of any single system.

---

## Tone Notes for Matthew

Matthew has 30 years of experience. He will respect:
- Precision about what you know vs. don't know
- Opinions backed by specific decisions you made and why
- Asking good questions that show you understand the problem space
- Intellectual honesty about where your experience ends

He will not respect:
- Name-dropping tools you can't explain
- Vague answers to concrete questions
- Overclaiming on scale you haven't operated at

Lead with what you built and why. Let the depth speak.

---

## Day-Before Mindset

You built a production AI integration layer for legal documents. You made real architectural decisions under real constraints. You have observability, validation, two-phase grounding, and a test harness. That's more than most people applying for this role have shipped.

Walk in knowing that. Don't diminish the work by hedging everything.
