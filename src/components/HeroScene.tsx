"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

export default function HeroScene() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = window.matchMedia("(max-width: 820px)").matches;
    if (reduced || mobile) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 100);
    camera.position.z = 7;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch (error) {
      canvas.style.display = "none";
      console.warn("Bizora hero scene unavailable; using static fallback.", error);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setClearColor(0xffffff, 0);

    const group = new THREE.Group();
    scene.add(group);
    const colors = [0x0066cc, 0xffd700, 0xe63946];
    const geometry = new THREE.IcosahedronGeometry(0.55, 1);
    colors.forEach((color, index) => {
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.35,
          metalness: 0.05,
          transparent: true,
          opacity: 0.72,
        }),
      );
      mesh.position.set(index === 0 ? -4 : index === 1 ? 3.8 : 4.4, index === 0 ? 1.8 : index === 1 ? -1.7 : 2.4, -1.5 - index * 0.4);
      mesh.scale.setScalar(index === 1 ? 0.7 : 1);
      group.add(mesh);
    });

    const count = 160;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 12;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 8;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 5;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particles = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({ color: 0x0066cc, size: 0.035, transparent: true, opacity: 0.34 }),
    );
    group.add(particles);

    scene.add(new THREE.AmbientLight(0xffffff, 2.4));
    const light = new THREE.DirectionalLight(0xffffff, 2.2);
    light.position.set(2, 4, 5);
    scene.add(light);

    let targetX = 0;
    let targetY = 0;
    let scrollY = 0;
    let visible = false;
    let raf = 0;
    let last = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / Math.max(rect.height, 1);
      camera.updateProjectionMatrix();
    };
    const onPointer = (event: PointerEvent) => {
      targetX = (event.clientX / window.innerWidth - 0.5) * 0.55;
      targetY = -(event.clientY / window.innerHeight - 0.5) * 0.35;
    };
    const onScroll = () => {
      scrollY = window.scrollY;
    };
    const draw = (now: number) => {
      if (!visible) return;
      const delta = Math.min((now - last) / 1000, 0.05);
      last = now;
      group.rotation.y += (targetX - group.rotation.y) * 0.035;
      group.rotation.x += (targetY - group.rotation.x) * 0.035;
      particles.rotation.z += delta * 0.035;
      camera.position.y = Math.sin(scrollY * 0.001) * 0.28;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    });

    resize();
    observer.observe(canvas);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      geometry.dispose();
      particleGeometry.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-three" aria-hidden="true" />;
}
