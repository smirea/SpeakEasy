<script lang="ts">
  // The words written on a picture: a name, its rating and its price. They sit on a dark fade, so any picture will do.
  let { name, rating, reviews, price, plain = false, small = false, large = false }: {
    name?: string;
    rating?: string;
    reviews?: string;
    price?: string;
    /** There is no picture behind it. */
    plain?: boolean;
    small?: boolean;
    large?: boolean;
  } = $props();
</script>

<div class="over" class:plain class:small class:large>
  {#if name}<span class="name" class:long={name.length > 44} title={name}>{name}</span>{/if}
  {#if rating || price}
    <span class="line">{#if rating}<span><i>★</i> {rating}{#if reviews}{" "}<small>({reviews})</small>{/if}</span>{/if}{#if price}<span class="price">{price}</span>{/if}</span>
  {/if}
</div>

<style>
  .over { position:absolute; inset:auto 0 0; display:flex; flex-direction:column; gap:2px; padding:34px 13px 10px; background:linear-gradient(to top,rgb(0 0 0/.8),rgb(0 0 0/.52) 48%,transparent); color:#fff; pointer-events:none; line-height:1.25; text-shadow:0 1px 2px rgb(0 0 0/.45); }
  .name { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; font-size:17px; font-weight:640; letter-spacing:-.018em; text-wrap:balance; overflow-wrap:anywhere; }
  .name.long { font-size:14.5px; }
  .line { display:flex; align-items:baseline; gap:10px; font-size:13px; font-weight:560; font-variant-numeric:tabular-nums; }
  i { color:#ffc857; font-style:normal; }
  small { font-size:12px; font-weight:450; opacity:.82; }
  .price { margin-inline-start:auto; font-weight:680; white-space:nowrap; }
  .small { padding:22px 8px 6px; }
  .small .line { font-size:12.5px; }
  .large { gap:4px; padding:64px 20px 14px; }
  .large .name { font-size:23px; letter-spacing:-.028em; line-height:1.18; }
  .large .name.long { font-size:19px; }
  .large .line { font-size:15px; }
  .large small { font-size:13.5px; }
  .plain { padding-top:0; background:none; color:var(--ink); text-shadow:none; }
  .plain i { color:var(--accent); }
</style>
