import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { StackedColumnChart } from "./chartViews";
import { ColumnChart } from "./ColumnChart";

it.each([
  ["columns", (labels: string[]) => <ColumnChart colorFor={() => "red"} data={labels.map((label) => ({ label, value: 1 }))} />],
  ["stacked columns", (labels: string[]) => (
    <StackedColumnChart formatLabel={(label) => label} labels={labels} series={[{ color: "red", id: "a", label: "A", values: labels.map(() => 1) }]} />
  )],
])("fits over 100 %s: no gaps, uncut dates and no Tab stop per column (#414)", (_, chart) => {
  const markup = (count: number) => renderToStaticMarkup(chart(Array.from({ length: count }, (_, day) => `Day ${day}`)));

  expect(markup(100)).toMatch(/flex items-end gap-/);
  expect(markup(100)).toContain("truncate");

  expect(markup(101)).not.toMatch(/flex items-end gap-/);
  expect(markup(101)).not.toContain("truncate");
  expect(markup(101)).not.toContain("tabindex");
});
