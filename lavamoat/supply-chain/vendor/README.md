# Prepacked dependencies
These are the package files from the previously locked Yarn archives, repacked
as local tarballs without running package scripts. Dependency versions and file
contents are unchanged. The tarballs are checked in so a cold install never
downloads and prepares those Git repositories. Yarn checks the resulting
archives against the checksums in the root lockfile.

| Package | Original source | Original Yarn archive SHA-512 |
| --- | --- | --- |
| `@reown/appkit-ethers5-react-native` | [9d96dac](https://github.com/OneKeyHQ/app-modules/commit/9d96daccc13625e5b3c8b236f9357956b049b884) | `153b7783394a95395c603b0567accac2c6a316988d79b6011d026edce1230aa693a9a812ed49f2e75d4b7430c60613ac0d5fbc59007d48f9f3eae329a02ffe60` |
| `@reown/appkit-scaffold-react-native` | [ef39e1c](https://github.com/OneKeyHQ/app-modules/commit/ef39e1c6682f8b50dc019a851f6e2211392d353a) | `2fa4d7c618def687eaf064321e0cd93f8006276cacfaa381dfcde5e7257b86ed667567b67a7dbbf09024a1fdc3307639e5f063c0c4d3212eced5241cacdb41ed` |
| `@reown/appkit-scaffold-utils-react-native` | [aa31ef6](https://github.com/OneKeyHQ/app-modules/commit/aa31ef69e5058bb822c40f0a706ee9bdd191b005) | `a653ab141ba389acd9e4a28360c6bb779df7c56e0ece38d9c9297ff96f818ec2102b9b7085505d1b722e753d183a064993ea0cefd28675868aac64c4a7674e76` |
| `avsc` | [a730cc8](https://github.com/Irys-xyz/avsc/commit/a730cc8018b79e114b6a3381bbb57760a24c6cef) | `49c1796264ea46bbcad6740bc6bc5c9925a92eb35b0795cbef608e7e7c1cb385abbe88f8eba36a4a734fccaa80813d2cb5d33abbbb1ccdd968a00ec7b3a23a1e` |

The Reown package manifests declare Apache-2.0; the license is included here.
The avsc tarball retains the original MIT license.

The Git provenance check exempts only the four exact local tarball descriptors
from its protocol check; other local files remain subject to the existing rule.
