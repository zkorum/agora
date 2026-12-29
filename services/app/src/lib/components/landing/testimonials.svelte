<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import SectionHeading from "$ui/landing/section-heading.svelte";
  import Text from "$ui/shared/text.svelte";

  const topRow = [
    {
      quote: () => m.testimonial_emily_quote(),
      name: () => m.testimonial_emily_name(),
      org: () => m.testimonial_emily_org(),
    },
    {
      quote: () => m.testimonial_nicholas_quote(),
      name: () => m.testimonial_nicholas_name(),
      org: () => m.testimonial_nicholas_org(),
    },
    {
      quote: () => m.testimonial_jeanlou_quote(),
      name: () => m.testimonial_jeanlou_name(),
      org: () => m.testimonial_jeanlou_org(),
    },
  ];
</script>

<section id="testimonials" class="scroll-mt-24">
  <div class="mx-auto max-w-[1376px]">
    <SectionHeading label={m.testimonials_label()} />

    <div class="relative overflow-hidden rounded-3xl bg-white">
      <div
        class="
          pointer-events-none absolute -top-10 -left-37 h-[1150px] w-[1484px]
          overflow-hidden opacity-60
        "
      >
        <enhanced:img
          alt=""
          loading="lazy"
          class="
            absolute top-[-0.04%] left-0 h-[100.08%] w-[105.25%] max-w-none
          "
          src="#lib/assets/testimonials-bg-new.png"
        />
      </div>
      <div
        class="
          relative z-10 flex flex-col gap-6 p-6
          sm:p-12
          lg:p-16
          xl:p-[128px]
        "
      >
        <div
          class="
            grid grid-cols-1 gap-6
            lg:grid-cols-3
          "
        >
          {#each topRow as testimonial (testimonial.name)}
            <div
              class="
                grid gap-6 rounded-2xl bg-white p-6 font-sans shadow-card
                sm:p-8
                lg:row-span-2 lg:grid-rows-subgrid lg:p-6
                xl:p-8
              "
            >
              <Text
                size="lg"
                class="
                  leading-7 text-pretty text-foreground italic
                  rtl:not-italic
                  [:lang(hi)]:not-italic
                  [:lang(ja)]:not-italic
                  [:lang(zh)]:not-italic
                "
              >
                <q class="[:lang(fr)]:[quotes:'«\00a0'_'\00a0»']"
                  >{testimonial.quote()}</q
                >
              </Text>
              <div class="min-w-0 wrap-anywhere">
                <div
                  aria-hidden="true"
                  class="mb-3 h-0.5 w-8 rounded-full gradient-primary"
                ></div>
                <Text
                  size="base"
                  weight="semibold"
                  leading="tight"
                  class="text-foreground"
                >
                  {testimonial.name()}
                </Text>
                <Text size="sm" class="mt-0.5 text-secondary-foreground">
                  {testimonial.org()}
                </Text>
              </div>
            </div>
          {/each}
        </div>
      </div>
    </div>
  </div>
</section>
