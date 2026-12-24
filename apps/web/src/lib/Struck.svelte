<script lang="ts">
  // A name, crossed out when someone proposes to drop it.
  let { name, out }: { name: string; out: boolean } = $props();
</script>

<span class:struck={out}>{name}</span>

<style>
  /* Crossed out with a pen: one stroke a line, drawn as it appears. */
  .struck {
    padding-inline:3px; margin-inline:-3px; box-decoration-break:clone; -webkit-box-decoration-break:clone;
    background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 14' preserveAspectRatio='none'%3E%3Cpath d='M1 8.6C22 5.4 48 9.8 78 6.9s58-3.4 84-1.2c14 1.2 26-.6 37-2.5-9 3.4-22 5.4-37 5-28-.8-54-1.6-84 1.4C46 12.4 20 8.8 1 8.6z' fill='%23e5605a'/%3E%3C/svg%3E") no-repeat 0 58% / 100% .82em;
    animation:strike 320ms cubic-bezier(.5,.1,.2,1) backwards;
  }
  @keyframes strike { from { background-size:0% .82em; } }
</style>
