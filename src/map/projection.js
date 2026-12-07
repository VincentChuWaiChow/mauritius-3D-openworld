// Map units: x east, y north, 10 m per unit, the explorer's projection with z flipped.
import {project} from '../explorer/core/geo.js';

export function toMap(point){const {x,z}=project(point);return [x,-z];}
