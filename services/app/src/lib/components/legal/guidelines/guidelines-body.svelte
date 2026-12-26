<script lang="ts">
  import type { GuidelinesContent } from "./index.i18n.js";

  let { content }: { content: GuidelinesContent } = $props();
</script>

<section>
  <h2>{content.moderationPrinciples.heading}</h2>
  <p>{content.moderationPrinciples.introduction}</p>
  <ul>
    {#each content.moderationPrinciples.principles as principle (principle.label)}
      <li><strong>{principle.label}</strong> {principle.description}</li>
    {/each}
  </ul>
</section>

<section>
  <h2>{content.communityStandards.heading}</h2>
  <p>{content.communityStandards.introduction}</p>

  {#each content.communityStandards.subsections as subsection (subsection.heading)}
    <h3>{subsection.heading}</h3>
    <ul>
      {#each subsection.rules as rule (rule)}
        <li>{rule}</li>
      {/each}
    </ul>
  {/each}
</section>

<section>
  <h2>{content.moderationProcess.heading}</h2>

  <h3>{content.moderationProcess.reporting.heading}</h3>
  <p>{content.moderationProcess.reporting.introduction}</p>
  <ul>
    {#each content.moderationProcess.reporting.categories as category (category.label)}
      <li><strong>{category.label}</strong> {category.description}</li>
    {/each}
  </ul>

  <h3>{content.moderationProcess.review.heading}</h3>
  <ul>
    {#each content.moderationProcess.review.rules as rule (rule)}
      <li>{rule}</li>
    {/each}
  </ul>
</section>

<section>
  <h2>{content.consequences.heading}</h2>
  <div class="overflow-x-auto rounded-xl border border-sky-lighter">
    <table>
      <thead>
        <tr>
          <th>{content.consequences.violationHeader}</th>
          <th>{content.consequences.consequenceHeader}</th>
        </tr>
      </thead>
      <tbody>
        {#each content.consequences.rows as row (row.label)}
          <tr>
            <td><strong>{row.label}</strong></td>
            <td>{row.description}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<section>
  <h2>{content.feedback.heading}</h2>
  <ul>
    {#each content.feedback.points as point (point)}
      <li>{point}</li>
    {/each}
  </ul>
  <p>{content.feedback.closing}</p>
  <p>
    {content.feedback.contactBeforeEmail}<a
      dir="ltr"
      href="mailto:legal@zkorum.com">legal@zkorum.com</a
    >{content.feedback.contactAfterEmail}
  </p>
</section>
