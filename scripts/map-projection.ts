/** The map's one projection: borders and pins are both projected when the data is built. */
import { geoEqualEarth, geoPath } from "d3-geo";
import { MAP_WIDTH } from "../src/lib/map/topology";

/** Equal Earth, so that areas compare truly; centred on 11° E, so that Chukotka is not cut in two. */
export const projection = geoEqualEarth()
  .rotate([-11, 0])
  .fitExtent([[4, 0], [MAP_WIDTH - 4, 486]], { type: "Sphere" })
  .precision(0.4);
// The plate ends at 58° S: below it there is only Antarctica, which no snapshot draws.
const top = projection([11, 84])![1];
projection.translate([projection.translate()[0], projection.translate()[1] - top + 4]);

export const toPath = geoPath(projection);
